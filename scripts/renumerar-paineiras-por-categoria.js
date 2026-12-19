#!/usr/bin/env node
'use strict';
// Correção administrativa do torneio Paineiras: preserva IDs, horários, quadras,
// participantes e resultados. Apenas os dois números técnicos e a ordem de chamada mudam.
const admin = require('../functions/node_modules/firebase-admin');
const { credentialPath } = require('./firebase-service-account-token.js');
const phaseOrder = require('../js/domain/phase-call-order.js');

const ID = 'tour_1796730331772_ceb376c436e7828be531aa9d2b4a91f2';
const UID = 'B17n7JCXYOfqahlcLZ0fKxGGyUu1';
const EXPECTED = 119;
const apply = process.argv.includes('--apply');
if (process.env.FIRESTORE_EMULATOR_HOST) throw Error('Emulador ativo');
process.env.GOOGLE_APPLICATION_CREDENTIALS = credentialPath(process.env);
admin.initializeApp({ projectId: 'scoreplace-app' });
const db = admin.firestore();
const rootRef = db.collection('tournaments').doc(ID);

function plan(root, snapshot) {
  if (!root.exists) throw Error('Torneio ausente');
  const t = root.data();
  if (t.name !== 'Ranking Social Paineiras FINALS' || t.ownerUid !== UID && t.organizerUid !== UID && t.createdBy !== UID && t.owner !== UID && !(t.adminUids || []).includes(UID))
    throw Error('Torneio ou organizador divergente');
  if (t.testModeEnabled !== false || snapshot.size !== EXPECTED) throw Error('Estado ou quantidade inesperados');
  const priority = (t.scheduleWindow?.categoryPriority || []).flatMap(row => row.categories || []);
  if (priority.length !== 7 || new Set(priority).size !== 7) throw Error('Prioridade de categorias inválida');
  const games = snapshot.docs.map(doc => ({ ref:doc.ref, jogo:doc.get('jogo') || {} }));
  const original = games.map(x => Number(x.jogo.scheduledGameNumber));
  if (new Set(original).size !== EXPECTED || original.some(n => !Number.isInteger(n) || n < 1 || n > EXPECTED))
    throw Error('Numeração original inconsistente');
  if (games.some(x => Number(x.jogo._gameNum) !== Number(x.jogo.scheduledGameNumber)))
    throw Error('Número exibido e número programado divergentes');
  if (games.some(x => x.jogo.winner != null || x.jogo.startedAt || x.jogo.courtCalledAt || x.jogo.completedAt || x.jogo.resultAt || x.jogo.liveScored || x.jogo.wo))
    throw Error('Há jogo ativo ou resultado real; conferir antes de renumerar');
  if (games.some(x => !priority.includes(x.jogo.category))) throw Error('Jogo fora das categorias programadas');
  const stages = priority.flatMap(category => [{ category,kind:'groups',parallel:false },{ category,kind:'elimination',parallel:false }]);
  const available = phaseOrder.stages({ scheduleWindow:{ ...t.scheduleWindow,phaseCallOrder:stages } });
  if (available.length !== stages.length || available.some((stage,i) => stage.category !== stages[i].category || stage.kind !== stages[i].kind))
    throw Error('Fases não correspondem ao plano salvo');
  const ordered = [];
  const ranges = [];
  for (const category of priority) {
    const groups = games.filter(x => x.jogo.category === category && Number(x.jogo.phaseIndex || 0) === 0)
      .sort((a,b) => a.jogo._gameNum - b.jogo._gameNum);
    const elimination = games.filter(x => x.jogo.category === category && Number(x.jogo.phaseIndex || 0) > 0)
      .sort((a,b) => a.jogo._gameNum - b.jogo._gameNum);
    if (!groups.length || groups.length % 3 || !elimination.length) throw Error('Grupo ou eliminatória incompleta: ' + category);
    const start = ordered.length + 1;
    ordered.push(...groups,...elimination);
    ranges.push({ category, groups:[start,start+groups.length-1],elimination:[start+groups.length,ordered.length] });
  }
  if (ordered.length !== EXPECTED || new Set(ordered.map(x => x.jogo.id)).size !== EXPECTED)
    throw Error('Cobertura incompleta da grade');
  const changes = ordered.map((x,i) => ({ ...x,before:x.jogo._gameNum,after:i+1 }))
    .filter(x => x.before !== x.after);
  return { ranges,changes,stages };
}

(async () => {
  if (!apply) {
    const [root,snapshot] = await Promise.all([rootRef.get(),rootRef.collection('matches').get()]);
    const p = plan(root,snapshot);
    console.log(JSON.stringify({ mode:'dry-run',games:EXPECTED,changes:p.changes.length,ranges:p.ranges },null,2));
    return;
  }
  const result = await db.runTransaction(async tx => {
    const [root,snapshot] = await Promise.all([tx.get(rootRef),tx.get(rootRef.collection('matches'))]);
    const p = plan(root,snapshot);
    p.changes.forEach(x => tx.update(x.ref,{
      'jogo._gameNum':x.after,'jogo.scheduledGameNumber':x.after
    }));
    tx.update(rootRef,{
      'scheduleWindow.phaseCallOrder':p.stages,
      '_phaseReadCertificate':admin.firestore.FieldValue.delete(),
      updatedAt:admin.firestore.FieldValue.serverTimestamp()
    });
    return {mode:'applied',games:EXPECTED,changes:p.changes.length,ranges:p.ranges};
  });
  const verify = await rootRef.collection('matches').get();
  const nums = verify.docs.map(d => d.get('jogo.scheduledGameNumber')).sort((a,b)=>a-b);
  if (nums.length !== EXPECTED || nums.some((n,i) => n !== i+1)) throw Error('Releitura da numeração falhou');
  console.log(JSON.stringify({...result,verified:true},null,2));
})().catch(e => { console.error(e.stack || e);process.exitCode=1; });
