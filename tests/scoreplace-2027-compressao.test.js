'use strict';
const assert=require('node:assert/strict');
const {sizes,filesFromHtml,totals}=require('../scripts/scoreplace-2027-compressao.cjs');
assert.deepEqual(filesFromHtml('<script src="js/a.js?v=1"></script><script src="js/a.js"></script><script src="js/b.js"></script>'),['js/a.js','js/b.js']);
const s=sizes('abc'.repeat(100));
for(const n of Object.values(s))assert.ok(n>0);
assert.deepEqual(totals([{build:{raw:4,gzip:3,br:2}},{build:{raw:5,gzip:4,br:3}}],'build'),{raw:9,gzip:7,br:5});
console.log('✓ medição de compressão: extração, tamanhos e soma');
