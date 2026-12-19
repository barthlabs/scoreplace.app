#!/usr/bin/env node
'use strict';
// Reparação pontual do jogo já chamado após escolhas presenciais confirmadas.
const fs = require('node:fs');
const path = require('node:path');
const admin = require('../functions/node_modules/firebase-admin');
const { credentialPath } = require('./firebase-service-account-token');

const ID = 'tour_1796730331772_ceb376c436e7828be531aa9d2b4a91f2';
const MATCH = 'ph-' + ID + '-1-c5-main-VC-R1-P1';
const BEFORE = ['GUSTAVO TOLEDO / KEVIN BREE', 'MARCELO SERRANO / HENRIQUE TANAKA'];
const AFTER = ['GUSTAVO TOLEDO / Fábio Ruggiero', 'MARCELO SERRANO / MAURICIO PETECA'];
const F_Uid = 'sJp4n9epf9WmBTcv2wWzOU7msAk1';
const M_Id = 'manual-' + ID + '-uuid-f7875ba4bab24121976375bb829f4319';
const apply = process.argv.includes('--apply');
if (process.env.FIRESTORE_EMULATOR_HOST) throw Error('Emulador ativo');
process.env.GOOGLE_APPLICATION_CREDENTIALS = credentialPath(process.env);
admin.initializeApp({ projectId:'scoreplace-app' });
const db = admin.firestore();
const ref = db.collection('tournaments').doc(ID);
const matchRef = ref.collection('matches').doc(MATCH);
const courtRef = ref.collection('courtState').doc('main');

function check(root, game, court) {
  if (!root.exists || root.get('name') !== 'Ranking Social Paineiras FINALS') throw Error('Torneio inesperado');
  const t = root.data(), m = game.get('jogo');
  if (!game.exists || !m || m.id !== MATCH || Number(m._gameNum) !== 45 || m.category !== 'Masc B- C+') throw Error('Jogo inesperado');
  if (m.winner || m.resultAt || m.startedAt || m.livePoints || m.scoreP1 != null || m.scoreP2 != null) throw Error('Jogo tem resultado ou pontuação');
  if (!court.exists || (m.courtCalledAt && !(court.data().released || {})[MATCH])) throw Error('Jogo ainda ocupa quadra');
  const book = t.phaseTieDecisions && t.phaseTieDecisions['0'] || {};
  const d1 = book['group-5:1:2'], d2 = book['group-12:1:2'];
  if (d1?.status !== 'complete' || d1.selectedKey !== 'uid:' + F_Uid ||
      d2?.status !== 'complete' || d2.selectedKey !== 'name:MAURICIO PETECA') throw Error('Escolha do árbitro divergente');
  const plan = t.phaseBracketPlanV1;
  const slot = plan?.matches?.find(x => x.id === MATCH);
  if (!slot) throw Error('Jogo ausente na chave planejada');
  for (let i=0;i<2;i++) {
    const key=i?'p2':'p1';
    if (![BEFORE[i],AFTER[i]].includes(m[key]) || ![BEFORE[i],AFTER[i]].includes(slot[key])) throw Error('Dupla alterada concorrente: '+key);
  }
  if (!m.team1Obj?.participants?.[1] || !m.team2Obj?.participants?.[1]) throw Error('Identidades ausentes');
  return { t,m,plan,slot };
}

function repaired(state) {
  const {m,plan,slot} = state;
  const team1 = JSON.parse(JSON.stringify(m.team1Obj));
  const team2 = JSON.parse(JSON.stringify(m.team2Obj));
  team1.displayName = team1.name = AFTER[0];
  team1.p2Name = 'Fábio Ruggiero';
  delete team1.p2ManualId;
  team1.p2Uid = F_Uid;
  Object.assign(team1.participants[1], { key:'uid:'+F_Uid, uid:F_Uid, name:'Fábio Ruggiero', manualParticipantId:null });
  team2.displayName = team2.name = AFTER[1];
  team2.p2Name = 'MAURICIO PETECA';
  team2.p2ManualId = M_Id;
  delete team2.p2Uid;
  Object.assign(team2.participants[1], { key:'manual:'+M_Id, uid:null, name:'MAURICIO PETECA', manualParticipantId:M_Id });
  slot.p1 = AFTER[0]; slot.p2 = AFTER[1];
  const next = {...m,p1:AFTER[0],p2:AFTER[1],team1Obj:team1,team2Obj:team2,team1Uids:[F_Uid],team2Uids:[]};
  delete next.p1Uid; delete next.p2Uid;
  return {next,plan};
}

(async()=>{
  if (!apply) {
    const [root,game,court] = await Promise.all([ref.get(),matchRef.get(),courtRef.get()]);
    const state=check(root,game,court);
    console.log(JSON.stringify({mode:'dry-run',rootUpdateTime:root.updateTime.toDate().toISOString(),gameUpdateTime:game.updateTime.toDate().toISOString(),before:[state.m.p1,state.m.p2],after:AFTER},null,2));
    return;
  }
  const backupDir=path.join(__dirname,'..','.claude','backups');
  fs.mkdirSync(backupDir,{recursive:true});
  const [beforeRoot,beforeGame,beforeCourt]=await Promise.all([ref.get(),matchRef.get(),courtRef.get()]);
  check(beforeRoot,beforeGame,beforeCourt);
  const backup=path.join(backupDir,'paineiras-jogo45-before-'+Date.now()+'.json');
  fs.writeFileSync(backup,JSON.stringify({rootUpdateTime:beforeRoot.updateTime.toDate().toISOString(),gameUpdateTime:beforeGame.updateTime.toDate().toISOString(),phaseBracketPlanV1:beforeRoot.get('phaseBracketPlanV1'),game:beforeGame.data()},null,2));
  await db.runTransaction(async tx=>{
    const [root,game,court]=await Promise.all([tx.get(ref),tx.get(matchRef),tx.get(courtRef)]);
    const state=check(root,game,court),{next,plan}=repaired(state);
    tx.update(ref,{phaseBracketPlanV1:plan,updatedAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.update(matchRef,{jogo:next});
  });
  const [afterRoot,afterGame]=await Promise.all([ref.get(),matchRef.get()]);
  const state=check(afterRoot,afterGame,await courtRef.get());
  if (state.m.p1 !== AFTER[0] || state.m.p2 !== AFTER[1] || state.slot.p1 !== AFTER[0] || state.slot.p2 !== AFTER[1]) throw Error('Verificação após escrita falhou');
  console.log(JSON.stringify({mode:'applied',verified:true,after:AFTER,backup},null,2));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
