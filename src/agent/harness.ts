// CONTRACT (owned by the agent-core task; this is a stub until it lands).
//
// The web server inserts a `runs` row with status 'queued' and then calls
// startRun(id) WITHOUT awaiting it. The harness owns the run from there:
//   - sets status 'running'
//   - writes `steps` rows as the agent works
//   - finishes with status 'done' (+ summary, findings) or 'error' (+ error)
// It must never throw to the caller; failures are recorded on the run row.
export async function startRun(runId: number): Promise<void> {
  void runId;
  throw new Error('harness not implemented yet');
}
