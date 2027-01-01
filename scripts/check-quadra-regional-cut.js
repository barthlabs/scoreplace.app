#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { candidate, currentSources, command, verifyFleet, verifyServedRows } =
  require('./check-tournament-contingency-writers');
const { sourceDescriptor, sourceDigest } = require('./operation-source-digest');

const root = path.resolve(__dirname,'..');
const read = file => JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const modes = ['v2','v3'];

function manifests() {
  const requirement = read('.backend-requerido-modo-quadra.json');
  assert.equal(requirement.schema,1);
  const {commit} = currentSources(requirement.sourceCommit);
  const rows = [];
  for (const version of modes) {
    const file = version === 'v2' ? 'operation-regions.json' : 'operation-regions-v3.json';
    const original = command('git',['show',requirement.compatibilityBase+':'+file]);
    assert.equal(fs.readFileSync(path.join(root,file),'utf8'),original,'Configuração pública alterada: '+file);
    const publicConfig = JSON.parse(original);
    const privateRows = read('.claude/tmp/operation-regions-manifest-'+version+'.json');
    const expectedCount = Object.keys(publicConfig.services).length * publicConfig.regions.length;
    assert.equal(privateRows.length,expectedCount);
    for (const [name,config] of Object.entries(publicConfig.services)) {
      for (const region of publicConfig.regions) {
        const matches = privateRows.filter(row=>row.name===name && row.region===region);
        assert.equal(matches.length,1,'Rota duplicada ou ausente: '+name+'/'+region);
        const row = matches[0];
        const writer = candidate({metadata:{name,labels:{'cloud.googleapis.com/location':region}},status:{url:row.url}});
        assert.equal(row.url,config.urls[region]);
        if (writer) {
          assert.equal(row.commit,commit);
          assert.equal(row.target,writer.target);
          assert.equal(row.codebase,writer.codebase);
          const descriptor = sourceDescriptor(writer.codebase,commit,true);
          assert.equal(row.sourceDigest,sourceDigest(writer.target,commit,descriptor));
          assert.deepEqual(row.compat,{source:config.digest,...(config.centralSourceDigest
            ? {central:config.centralSourceDigest} : {})});
        } else {
          assert.equal(row.sourceDigest,config.digest);
          assert(row.compat == null && row.target,'Controle sem revisão correspondente');
        }
        rows.push(row);
      }
    }
  }
  return {rows,commit};
}

async function main(mode) {
  assert(['--local','--live'].includes(mode),'Use --local ou --live.');
  const {rows,commit} = manifests();
  if (mode==='--live') {
    await verifyServedRows(rows);
    const protectedRows = verifyFleet(commit);
    const byKey=new Map(protectedRows.map(row=>[row.name+'/'+row.region,row]));
    for (const row of rows.filter(row=>row.compat)) {
      const live=byKey.get(row.name+'/'+row.region);
      assert(live && live.revision===row.revision && live.image===row.image && live.sourceDigest===row.sourceDigest,
        'Escritor mudou durante a verificação: '+row.name+'/'+row.region);
    }
  }
  console.log('✓ Contrato público preservado e manifesto de quadra conferido'+(mode==='--live' ? ' em produção.' : '.'));
}

if (require.main===module) main(process.argv[2]).catch(error=>{
  console.error('✗ Gate regional do Modo Quadra: '+error.message);
  process.exitCode=1;
});
module.exports={manifests};
