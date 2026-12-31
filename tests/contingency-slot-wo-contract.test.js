'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const child = require('node:child_process');
child.execFileSync(process.execPath,['scripts/sync-operation-receipt-core.js','--check']);
const main = fs.readFileSync('functions/index.js','utf8');
const draw = fs.readFileSync('functions-autodraw/index.js','utf8');
const slot = main.slice(main.indexOf('exports.editCanonicalTournamentSlot'),main.indexOf('function _assertLegacyRosterStillAuthoritative'));
const wo = draw.slice(draw.indexOf('exports.applyTournamentWO'),draw.indexOf('exports.previewTournamentTeamWO'));
assert(slot.includes("parseCommand(input,'roster-slot',HttpsError)"));
assert(wo.includes("parseCommand(input,'match-wo',HttpsError)"));
assert(slot.includes('if (operation?.replay) return operation.replay'));
assert(wo.includes('if (operation?.replay) return operation.replay'));
assert(slot.includes('}) : reply;'),'campos de offline não entram na resposta online de vaga');
assert(wo.includes('return { ok: true, result, tournament: boundary.clean, matchUpdates };'));
assert(wo.includes('identity !== decision.memberIdentity'));
assert(fs.readFileSync('functions/tournament-contingency-session.js','utf8')
  .includes("'failed-precondition','device-reserved'"));
(async () => {
  const transport = fs.readFileSync('js/firebase-db.js','utf8');
  const body = transport.slice(transport.indexOf('  async _callFn('),transport.indexOf('  // Escala de arbitragem'));
  const window = {
    firebase:{auth:()=>({currentUser:{getIdToken:async ()=>'fixture-token'}}),
      app:()=>({ options:{projectId:'scoreplace-app'} })},
    ScoreplaceOperationRouter:{names:['assignMatchCourt'],call:async ()=> 'regional'}
  };
  const requests = [];
  const mockFetch = async (url,options) => {
    requests.push([url,JSON.parse(options.body)]);
    return {ok:false,json:async ()=>({error:{status:'ABORTED',message:'Quadra alterada',details:{reason:'court-conflict'}}})};
  };
  const db = new Function('window','fetch','return ({'+body+'});')(window,mockFetch);
  db._centralCallableUrl = name => 'https://fixture-central.test/' + name;
  assert.equal(await db._callFn('assignMatchCourt',{tournamentId:'fixture'}),'regional');
  const envelope = { type:'court',seq:1 };
  await assert.rejects(db._callFn('assignMatchCourt',{contingencyEnvelope:envelope}),
    error=>error.code==='functions/aborted' && error.details.reason==='court-conflict');
  assert.deepEqual(requests,[['https://fixture-central.test/assignMatchCourt',{data:{contingencyEnvelope:envelope}}]]);
  console.log('✓ Modo Quadra: contratos de W.O./vaga, recibos e transporte central da fila');
})().catch(error=>{ console.error(error); process.exitCode=1; });
