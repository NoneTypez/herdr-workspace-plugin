// Load average (sysctl -n vm.loadavg → "{ 3.21 2.80 2.50 }"): the 1-minute value; AIO's verify waits at ≥ 15.
export const LOAD_HIGH = 15;

export function parseLoad(stdout) {
  const n = Number.parseFloat(String(stdout ?? "").replace(/[{}]/g, " ").trim().split(/\s+/)[0]);
  return Number.isFinite(n) ? n : null;
}

export const loadHigh = (load) => load !== null && load !== undefined && load >= LOAD_HIGH;
