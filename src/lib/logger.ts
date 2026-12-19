type Level = "info" | "warn" | "error";

function log(level: Level, message: string, meta?: unknown): void {
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}`;
  if (meta !== undefined) console[level === "error" ? "error" : level === "warn" ? "warn" : "log"](line, meta);
  else console[level === "error" ? "error" : level === "warn" ? "warn" : "log"](line);
}

export const logger = {
  info: (message: string, meta?: unknown) => log("info", message, meta),
  warn: (message: string, meta?: unknown) => log("warn", message, meta),
  error: (message: string, meta?: unknown) => log("error", message, meta),
};
