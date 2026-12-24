/** Structured JSON logging (stdout) — ingestible by any log pipeline / OpenTelemetry collector. */
type Fields = Record<string, unknown>;
const emitLine = (level: string, msg: string, f?: Fields) => {
  if (process.env.LOG_LEVEL === "silent") return;
  if (level === "info" && process.env.LOG_LEVEL === "warn") return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...f });
  (level === "error" ? console.error : console.log)(line);
};
export const log = { info: (m: string, f?: Fields) => emitLine("info", m, f), warn: (m: string, f?: Fields) => emitLine("warn", m, f), error: (m: string, f?: Fields) => emitLine("error", m, f) };
