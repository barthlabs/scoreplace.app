'use strict';
const assert=require('node:assert/strict');
const {summarizeRows}=require('../scripts/scoreplace-2027-lab-summary.cjs');
const out=summarizeRows([{key:'b',samples:[{lcpMs:null,errors:1}]},
 {key:'a',samples:[{navigationMs:1},{navigationMs:3},{navigationMs:5},{navigationMs:7}]}]);
assert.deepEqual(Object.keys(out),['a','b']);
assert.deepEqual(out.a.metrics.navigationMs,{count:4,median:4,p95:7});
assert.deepEqual(out.b.metrics.lcpMs,{count:0,median:null,p95:null});
assert.equal(out.b.errors,1);
const odd=summarizeRows([{key:'x',samples:[{cls:1},{cls:2},{cls:3}]}]);
assert.equal(odd.x.metrics.cls.median,2);
console.log('✓ agregação de laboratório e ausência verificadas');
