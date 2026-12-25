'use strict';
function summarize(samples) {
  if (!Array.isArray(samples) || !samples.length ||
      samples.some(value => !Number.isFinite(value) || value < 0)) {
    throw new TypeError('Amostras devem ser números finitos e não negativos.');
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  return { count: n, median, p95: sorted[Math.ceil(0.95 * n) - 1] };
}
module.exports = { summarize };
