// logger.js
export function log(message, meta = {}) {
    console.log(`[INFO] ${message}`, meta);
  }
  export function warn(message, meta = {}) {
    console.warn(`[WARN] ${message}`, meta);
  }
  export function error(message, meta = {}) {
    console.error(`[ERROR] ${message}`, meta);
  }
  