'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { verificar, hashes, alternar } = require('../scripts/scoreplace-2027-reversao.cjs');
const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(),'sp-reversao-'));
function fixture(nome,v) {
  const dir = path.join(sandboxDir,nome);
  fs.mkdirSync(path.join(dir,'js'),{recursive:true});
  for (const [p,s] of Object.entries({
    'version.txt':v, 'js/store.js':"SCOREPLACE_VERSION = '" + v + "';",
    'sw.js':"var CACHE_NAME = 'scoreplace-v" + v + "';",
    'index.html':'<meta name="sp-shell" content="' + v + '"><script src="js/store.js?v=1#x"></script><link href="//example.org/a">'
  })) fs.writeFileSync(path.join(dir,p),s);
  return dir;
}
try {
  const a=fixture('atual','1.2.2'), b=fixture('anterior','1.2.1');
  assert.deepEqual(verificar(a),[]);
  const htmlPath=path.join(a,'index.html'), html=fs.readFileSync(htmlPath,'utf8');
  fs.writeFileSync(htmlPath,'<script src="../x.js"></script>');
  const errors=verificar(a);
  assert.ok(errors.some(e=>e.includes('shell')));
  assert.ok(errors.some(e=>e.includes('fora da raiz')));
  fs.writeFileSync(htmlPath,html);
  const initial=hashes(a);
  const rename=fs.renameSync;
  try {
    fs.renameSync=(from,to)=>{
      if (from===a+'.ativo') throw Error('falha simulada');
      return rename(from,to);
    };
    assert.throws(()=>alternar(a,b),AggregateError);
  } finally { fs.renameSync=rename; }
  fs.renameSync(a+'.ativo',a);
  assert.equal(hashes(a),initial);
  fs.writeFileSync(path.join(b,'version.txt'),'inconsistente');
  assert.throws(()=>alternar(a,b));
  assert.equal(hashes(a),initial);
  fs.writeFileSync(path.join(b,'version.txt'),'1.2.1');
  fs.mkdirSync(a+'.ativo');
  assert.throws(()=>alternar(a,b),/destino temporário/);
  fs.rmdirSync(a+'.ativo');
  assert.equal(hashes(a),initial);
  alternar(a,b);
  assert.equal(hashes(a),initial);
  fs.writeFileSync(path.join(a,'version.txt'),'9.9.9');
  assert.ok(verificar(a).some(e=>e.includes('store')));
  fs.writeFileSync(path.join(a,'version.txt'),'1.2.2');
  fs.writeFileSync(path.join(a,'sw.js'),"var CACHE_NAME = 'old';");
  assert.ok(verificar(a).some(e=>e.includes('cache')));
  fs.writeFileSync(path.join(a,'sw.js'),"var CACHE_NAME = 'scoreplace-v1.2.2';");
  fs.unlinkSync(path.join(a,'js/store.js'));
  assert.ok(verificar(a).some(e=>e.includes('asset ausente')));
  fs.writeFileSync(path.join(a,'js/store.js'),"SCOREPLACE_VERSION = '1.2.2';");
  fs.writeFileSync(path.join(a,'extra'),'x');
  assert.notEqual(hashes(a),initial);
  fs.unlinkSync(path.join(a,'extra'));
  assert.equal(hashes(a),initial);
  fs.symlinkSync('js/store.js',path.join(a,'alias'));
  assert.notEqual(hashes(a),initial);
  fs.unlinkSync(path.join(a,'alias'));
  assert.equal(hashes(a),initial);
  fs.unlinkSync(path.join(a,'js/store.js'));
  assert.notEqual(hashes(a),initial);
} finally { fs.rmSync(sandboxDir,{recursive:true,force:true}); }
console.log('✓ reversão estática isolada e mutações verificadas');
