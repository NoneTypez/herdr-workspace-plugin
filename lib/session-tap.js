// Which Herdr terminal a Claude session runs in. The statusLine bridge sees the session's
// payload and HC_TERMINAL_ID (set by herdr-core in the terminal's environment); nothing else
// from the environment is read.

export function sessionRecord(payload, terminal, nowSec) {
  const sid = payload?.session_id;
  if (!sid || !terminal) return null;
  return {
    sid,
    terminal,
    cwd: payload.workspace?.current_dir ?? payload.cwd ?? null,
    transcript: payload.transcript_path ?? null,
    ts: nowSec,
  };
}
