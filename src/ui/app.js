const POLL_MS = 2000;
const $ = (id) => document.getElementById(id);

let selectedRunId = null;
let lastRunJson = '';
let pollTimer = null;

// Small DOM builder so untrusted run/step text always goes through textContent, never innerHTML.
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c != null && c !== false && c !== '') node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

const badge = (cls, text) => el('span', { className: `badge ${cls}` }, text);

async function api(path, method, body) {
  const res = await fetch(path, body === undefined ? undefined : {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function formatAction(action) {
  if (!action) return '';
  if (typeof action === 'object' && typeof action.action === 'string') {
    const { action: name, ...rest } = action;
    if (Object.keys(rest).length === 1 && Array.isArray(rest.coordinate)) return `${name} [${rest.coordinate.join(', ')}]`;
    return Object.keys(rest).length ? `${name} ${JSON.stringify(rest)}` : name;
  }
  return JSON.stringify(action);
}

function renderKeyStatus({ hasApiKey, apiKeyHint }) {
  const status = $('key-status');
  status.textContent = hasApiKey ? `Key: ${apiKeyHint}` : 'No API key set';
  status.className = hasApiKey ? 'muted' : 'error-text';
}

async function loadRuns() {
  const runs = await api('/api/runs');
  const items = runs.length
    ? runs.map((r) => el('li',
        { className: `run-item${r.id === selectedRunId ? ' selected' : ''}`, onClick: () => selectRun(r.id) },
        el('div', { className: 'row' }, el('strong', {}, `#${r.id}`), badge(`status-${r.status}`, r.status)),
        el('div', { className: 'truncate' }, r.task),
        el('div', { className: 'muted small truncate' }, r.target_url)))
    : [el('li', { className: 'muted' }, 'No runs yet.')];
  $('runs-list').replaceChildren(...items);
}

function openLightbox(src, caption) {
  $('lightbox-img').src = src;
  $('lightbox-caption').textContent = caption;
  $('lightbox').showModal();
}

function renderStep(runId, step) {
  const isAlert = step.kind === 'console' || step.kind === 'network';
  const actionStr = formatAction(step.action);
  const shotUrl = step.hasScreenshot ? `/api/runs/${runId}/steps/${step.id}/screenshot` : null;
  return el('li', { className: `step${isAlert ? ' step-alert' : ''}` },
    el('div', { className: 'step-body' },
      el('div', { className: 'row' },
        badge(`kind-${step.kind}`, step.kind),
        el('span', { className: 'muted small' }, `#${step.idx}`),
        actionStr && el('code', { className: 'action' }, actionStr)),
      step.text && el('pre', { className: 'step-text' }, step.text)),
    shotUrl && el('img', {
      className: 'thumb', src: shotUrl, loading: 'lazy', alt: `Step ${step.idx} screenshot`,
      onClick: () => openLightbox(shotUrl, `Step #${step.idx} (${step.kind}) ${actionStr}`.trim()),
    }));
}

function renderRunDetail(run) {
  const findings = Array.isArray(run.findings) ? run.findings : [];
  const steps = Array.isArray(run.steps) ? run.steps : [];
  $('detail').replaceChildren(...[
    el('div', { className: 'row' }, el('h2', {}, `Run #${run.id}`), badge(`status-${run.status}`, run.status)),
    el('p', { className: 'muted small' }, [run.target_url, run.repo_url].filter(Boolean).join(' · ')),
    el('p', { className: 'task' }, run.task),
    run.error && el('div', { className: 'error-box' }, `Error: ${run.error}`),
    findings.length > 0 && el('div', {},
      el('h3', {}, `Findings (${findings.length})`),
      el('ul', { className: 'findings' }, ...findings.map((f) => el('li', { className: 'finding' },
        badge(`sev-${String(f.severity || 'info').toLowerCase()}`, f.severity || 'info'),
        el('strong', {}, f.title || 'Untitled finding'),
        f.details && el('p', { className: 'small' }, f.details))))),
    run.summary && el('div', {}, el('h3', {}, 'Summary'), el('pre', { className: 'summary' }, run.summary)),
    el('div', {},
      el('h3', {}, `Timeline (${steps.length} steps)`),
      steps.length
        ? el('ol', { className: 'timeline' }, ...steps.map((s) => renderStep(run.id, s)))
        : el('p', { className: 'muted small' }, 'No steps recorded yet.')),
  ].filter(Boolean));
}

async function selectRun(id) {
  selectedRunId = id;
  clearTimeout(pollTimer);
  try {
    const run = await api(`/api/runs/${id}`);
    if (selectedRunId !== id) return;
    // Skip re-render when polled data is unchanged to avoid DOM flicker / losing text selection.
    const serialized = JSON.stringify(run);
    if (serialized !== lastRunJson) {
      lastRunJson = serialized;
      renderRunDetail(run);
    }
    await loadRuns();
    if (selectedRunId === id && (run.status === 'queued' || run.status === 'running')) {
      pollTimer = setTimeout(() => void selectRun(id), POLL_MS);
    }
  } catch (err) {
    if (selectedRunId !== id) return;
    lastRunJson = '';
    $('detail').replaceChildren(el('p', { className: 'error-text' }, err.message));
  }
}

$('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('api-key');
  try {
    renderKeyStatus(await api('/api/settings', 'PUT', { anthropicApiKey: input.value }));
    input.value = '';
  } catch (err) {
    $('key-status').textContent = err.message;
    $('key-status').className = 'error-text';
  }
});

$('run-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = $('run-form-error');
  errEl.hidden = true;
  const fd = new FormData(form);
  try {
    const { id } = await api('/api/runs', 'POST', {
      targetUrl: fd.get('targetUrl'), repoUrl: fd.get('repoUrl'), task: fd.get('task'),
    });
    form.elements.task.value = '';
    await selectRun(id);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
});

const lightbox = $('lightbox');
$('lightbox-close').addEventListener('click', () => lightbox.close());
lightbox.addEventListener('click', (e) => { if (e.target === lightbox) lightbox.close(); });

api('/api/settings').then(renderKeyStatus).catch((e) => { $('key-status').textContent = e.message; });
void loadRuns();
