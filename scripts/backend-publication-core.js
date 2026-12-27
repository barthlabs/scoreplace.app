'use strict';

// O manifesto de um corte direcionado não substitui o carimbo do codebase:
// ele só prova as callables declaradas, no commit exato que tocou autodraw.
function autodrawExports(source) {
  return new Set(Array.from(String(source || '').matchAll(/^exports\.([A-Za-z0-9_]+)\s*=/gm), match => match[1]));
}

function validFunctionNames(names, exportedNames) {
  return Array.isArray(names) && names.length > 0 && new Set(names).size === names.length &&
    names.every(name => typeof name === 'string' && /^[A-Za-z0-9_]+$/.test(name) && exportedNames.has(name));
}

function validDeltaManifest(manifest, exportedNames) {
  return !!manifest && manifest.schema === 1 && typeof manifest.backendCommit === 'string' &&
    /^[a-f0-9]{40}$/.test(manifest.backendCommit) && validFunctionNames(manifest.functions, exportedNames);
}

function checkTargetedPublication(manifest, receipt, backendCommit, exportedNames) {
  if (!manifest || manifest.schema !== 1 || manifest.backendCommit !== backendCommit ||
      !Array.isArray(manifest.functions) || manifest.functions.length === 0) {
    return { ok:false, reason:'manifesto ausente, vazio ou de outro commit' };
  }
  const names = manifest.functions;
  if (!validFunctionNames(names, exportedNames)) {
    return { ok:false, reason:'manifesto contém função repetida ou inexistente' };
  }
  const entries = receipt && receipt.schema === 1 && receipt.entries && typeof receipt.entries === 'object'
    ? receipt.entries : {};
  const missing = names.filter(name => {
    const entry = entries[name];
    return !entry || entry.backendCommit !== backendCommit || entry.mode !== 'only' ||
      entry.result !== 'success' || !/^\d{4}-\d\d-\d\dT/.test(String(entry.deployedAt || ''));
  });
  return missing.length ? { ok:false, reason:'funções sem recibo confirmado: ' + missing.join(', ') }
    : { ok:true, verified:names, unverified:exportedNames.size - names.length };
}

function checkRequiredReceipts(delta, receipt, exportedNames) {
  const blocks = delta.requiredReceipts;
  if (blocks === undefined) return { ok:true, verified:[] };
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return { ok:false, reason:'schema do manifesto delta inválido (requiredReceipts)' };
  }
  const seen = new Set(delta.functions);
  const verified = [];
  for (const [index, block] of blocks.entries()) {
    const sha = block && block.backendCommit;
    const label = `requiredReceipts[${index}]`;
    if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha)) {
      return { ok:false, reason:`${label} @invalid: SHA inválida` };
    }
    const prefix = `${label} @${sha.slice(0, 8)}: `;
    const duplicate = Array.isArray(block.functions) && block.functions.find(name => seen.has(name));
    if (duplicate) return { ok:false, reason:prefix + 'função repetida: ' + duplicate };
    const result = checkTargetedPublication({ schema:1, backendCommit:sha, functions:block.functions },
      receipt, sha, exportedNames);
    if (!result.ok) return { ok:false, reason:prefix + result.reason };
    result.verified.forEach(name => seen.add(name));
    verified.push(...result.verified);
  }
  return { ok:true, verified };
}

module.exports = { autodrawExports, checkTargetedPublication, validDeltaManifest, checkRequiredReceipts };
