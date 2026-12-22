// Browser-scoped computer use: one headless Chromium page, driven by the
// computer-use actions (screenshot, left_click, type, ...) via Playwright.
// There is no desktop/VM here, so the model never sees (or can break) anything
// outside the page. The trade-off: no address bar, tabs or native dialogs.
import { chromium } from 'playwright';

// 1280x800 is the size the computer-use docs recommend for web apps. We never
// scale screenshots, so the model's coordinates are exactly Playwright's.
const VIEWPORT = { width: 1280, height: 800 };
const SETTLE_MS = 300; // let the UI react before we screenshot

export type Browser = {
  /** Run one computer-use member (`name` + `input`); returns the text result. */
  execute(name: string, input: Record<string, any>): Promise<string>;
  screenshot(): Promise<Buffer>; // JPEG
  close(): Promise<void>;
};

// Claude uses xdotool key names ("Return", "ctrl+a", "Page_Down"); Playwright wants DOM names.
// ctrl -> ControlOrMeta so the common ctrl+a/c/v shortcuts also work when Chromium runs on macOS.
const KEY_ALIASES: Record<string, string> = {
  return: 'Enter', kpenter: 'Enter', ctrl: 'ControlOrMeta', control: 'ControlOrMeta', super: 'Meta',
  cmd: 'Meta', esc: 'Escape', pageup: 'PageUp', prior: 'PageUp', pagedown: 'PageDown', next: 'PageDown',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
};
function keyName(key: string): string {
  const k = key.toLowerCase().replaceAll('_', '');
  return KEY_ALIASES[k] ?? (k.length > 1 ? k[0].toUpperCase() + k.slice(1) : key);
}
const combo = (text: string) => text.split('+').map(keyName).join('+');

export async function launchBrowser(
  url: string,
  onEvent: (kind: 'console' | 'network', text: string) => void,
): Promise<Browser> {
  const browser = await chromium.launch(); // headless by default
  const page = await (await browser.newContext({ viewport: VIEWPORT })).newPage();

  // Things the agent can't see in a screenshot but a QA report cares about.
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    if (m.text().startsWith('Failed to load resource')) return; // the `response` handler below reports it with the URL
    onEvent('console', `console.${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => onEvent('console', `uncaught exception: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400) onEvent('network', `${r.status()} ${r.request().method()} ${r.url()}`);
  });
  page.on('requestfailed', (r) => onEvent('network', `FAILED ${r.method()} ${r.url()}: ${r.failure()?.errorText}`));
  page.on('dialog', (d) => { // alert/confirm would otherwise block silently
    onEvent('console', `${d.type()} dialog: ${d.message()}`);
    void d.accept();
  });

  try {
    await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
  } catch (e) {
    await browser.close(); // otherwise the orphaned Chromium keeps the process alive
    throw e;
  }

  let cursor: [number, number] = [VIEWPORT.width / 2, VIEWPORT.height / 2];
  const point = (c?: number[]): [number, number] => {
    if (!c) return cursor;
    const [x, y] = c;
    if (!(x >= 0 && x < VIEWPORT.width && y >= 0 && y < VIEWPORT.height)) {
      throw new Error(`coordinate [${x}, ${y}] is outside the ${VIEWPORT.width}x${VIEWPORT.height} screen`);
    }
    return (cursor = [x, y]);
  };
  // `text` on clicks/scrolls = modifier keys held only for that action.
  const holding = async (text: string | undefined, fn: () => Promise<void>) => {
    const keys = text ? text.split('+').map(keyName) : [];
    for (const k of keys) await page.keyboard.down(k);
    try { await fn(); } finally { for (const k of keys.reverse()) await page.keyboard.up(k); }
  };

  const screenshot = () => page.screenshot({ type: 'jpeg', quality: 70 });

  return {
    screenshot,
    close: () => browser.close(),
    async execute(name, input) {
      switch (name) {
        case 'screenshot':
          return 'OK';
        case 'left_click': case 'right_click': case 'middle_click': case 'double_click': case 'triple_click': {
          const [x, y] = point(input.coordinate);
          const button = name.startsWith('right') ? 'right' : name.startsWith('middle') ? 'middle' : 'left';
          const clickCount = name.startsWith('double') ? 2 : name.startsWith('triple') ? 3 : 1;
          await holding(input.text, () => page.mouse.click(x, y, { button, clickCount }));
          break;
        }
        case 'left_click_drag': {
          const [sx, sy] = point(input.start_coordinate);
          await holding(input.text, async () => {
            await page.mouse.move(sx, sy);
            await page.mouse.down();
            const [x, y] = point(input.coordinate);
            await page.mouse.move(x, y, { steps: 10 }); // intermediate moves, or drag handlers never fire
            await page.mouse.up();
          });
          break;
        }
        case 'mouse_move': await page.mouse.move(...point(input.coordinate)); break;
        case 'left_mouse_down': await page.mouse.down(); break;
        case 'left_mouse_up': await page.mouse.up(); break;
        case 'cursor_position': return `X=${cursor[0]}, Y=${cursor[1]}`;
        case 'scroll': {
          await page.mouse.move(...point(input.coordinate));
          const px = (input.scroll_amount ?? 3) * 100; // one wheel click ~ 100px
          const [dx, dy] = { up: [0, -px], down: [0, px], left: [-px, 0], right: [px, 0] }[input.scroll_direction as string] ?? [0, 0];
          await holding(input.text, () => page.mouse.wheel(dx, dy));
          break;
        }
        case 'type': await page.keyboard.type(String(input.text), { delay: 10 }); break;
        case 'key':
          // Reload is browser chrome, not a page event, so a synthetic key press would do nothing.
          if (/^(f5|(ctrl|cmd|super)\+(shift\+)?r)$/i.test(input.text)) await page.reload();
          else for (let i = 0; i < (input.repeat ?? 1); i++) await page.keyboard.press(combo(input.text));
          break;
        case 'wait': await page.waitForTimeout(Math.min(input.duration ?? 1, 30) * 1000); return 'OK';
        default: throw new Error(`unsupported action: ${name}`);
      }
      await page.waitForTimeout(SETTLE_MS);
      return 'OK';
    },
  };
}
