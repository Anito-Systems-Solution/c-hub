// The one JSON-line logger for Project Scripts (verification.md §4). Each line carries `time`, `level`,
// `module: "scripts"` and `event`. A script that needs more on every line passes it in `base`, as the autopilot does
// with `feature` and `correlation_id`.

/**
 * A logger whose `info`, `warn` and `error(event, fields)` each write one JSON line through `write` (default
 * stdout). The other `base` fields go on every line.
 */
export function createLog({ write = console.log, ...base } = {}) {
  const writeAt = (level) => (event, fields) =>
    write(JSON.stringify({ time: new Date().toISOString(), level, module: "scripts", ...base, event, ...fields }));
  return { info: writeAt("info"), warn: writeAt("warn"), error: writeAt("error") };
}

export const log = createLog();
