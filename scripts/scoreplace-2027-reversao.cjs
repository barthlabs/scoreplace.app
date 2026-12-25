'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function verificar(dir) {
  const erros = [];
  const ler = p => { try { return fs.readFileSync(path.join(dir,p),'utf8'); } catch (e) { erros.push('arquivo ausente ou ilegível: ' + p); return ''; } };
  try {
    const v = ler('version.txt').trim();
    if (!v || ler('js/store.js').match(/SCOREPLACE_VERSION\s*=\s*["']([^"']+)["']/)?.[1] !== v) erros.push('store: versão divergente');
    if (ler('sw.js').match(/CACHE_NAME\s*=\s*["']scoreplace-v([^"']+)["']/)?.[1] !== v) erros.push('cache: versão divergente');
    const html = ler('index.html').replace(/<!--[\s\S]*?-->/g,'');
    if (!html.includes('name="sp-shell" content="' + v + '"')) erros.push('shell: versão divergente');
    for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) || []) {
      const url = (tag.match(/\b(?:src|href)=["']([^"']+)["']/i) || [])[1];
      if (!url || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(url)) continue;
      const rel = url.split(/[?#]/)[0].replace(/^\//,'');
      if (!rel) continue;
      if (rel.split('/').includes('..')) { erros.push('asset fora da raiz: ' + rel); continue; }
      if (!fs.existsSync(path.join(dir,rel))) erros.push('asset ausente: ' + rel);
    }
  } catch (e) { erros.push(e.message); }
  return erros;
}
function hashes(dir) {
  const out = {};
  function walk(base) {
    for (const ent of fs.readdirSync(path.join(dir,base),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
      const rel = path.join(base,ent.name);
      if (ent.isDirectory()) walk(rel);
      // Registra o alvo sem seguir links simbólicos.
      else if (ent.isSymbolicLink()) out[rel] = 'link:' + fs.readlinkSync(path.join(dir,rel));
      else if (ent.isFile()) out[rel] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,rel))).digest('hex');
      else throw Error('tipo de arquivo não suportado: ' + rel);
    }
  }
  walk('');
  return JSON.stringify(out);
}
function alternar(atual, anterior) {
  const a = hashes(atual), b = hashes(anterior);
  for (const dir of [atual,anterior]) {
    const erros = verificar(dir);
    if (erros.length) throw Error(erros.join('\n'));
  }
  const ativo = atual + '.ativo';
  if (fs.existsSync(ativo)) throw Error('destino temporário já existe');
  fs.renameSync(atual,ativo);
  let moved = false, erro;
  try {
    fs.renameSync(anterior,atual);
    moved = true;
    if (hashes(atual) !== b) throw Error('integridade da versão anterior');
  } catch (e) { erro = e; }
  const falhas = [];
  if (moved) {
    try { fs.renameSync(atual,anterior); } catch (e) { falhas.push(e); }
  }
  if (!falhas.length) {
    try { fs.renameSync(ativo,atual); } catch (e) { falhas.push(e); }
  }
  if (falhas.length) throw new AggregateError(erro ? [erro,...falhas] : falhas, 'falha ao restaurar diretórios temporários');
  if (erro) throw erro;
  if (hashes(atual) !== a || hashes(anterior) !== b) throw Error('integridade após alternância');
}
module.exports = { verificar, hashes, alternar };
