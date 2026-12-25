'use strict';
const assert = require('node:assert/strict');
const { summarize } = require('../scripts/scoreplace-2027-statistics.cjs');
assert.deepEqual(summarize([4, 1, 3, 2]), { count: 4, median: 2.5, p95: 4 });
assert.deepEqual(summarize(Array.from({length:20}, (_, i) => i + 1)), { count: 20, median: 10.5, p95: 19 });
assert.deepEqual(summarize([0]), { count: 1, median: 0, p95: 0 });
for (const invalid of [[], [NaN], [Infinity], [-1], ['2'], null]) {
  assert.throws(() => summarize(invalid), TypeError);
}
console.log('ScorePlace 2027: agregação de amostras OK');
