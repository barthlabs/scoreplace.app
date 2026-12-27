'use strict';
const crypto = require('crypto');
const {millis} = require('./tournament-final-report-core');
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const BATCH = 400;
// Evita disparos retroativos ao reconstruir relatórios históricos.
const DELIVERY_CUTOFF_MS = Date.parse('2026-12-26T00:00:00Z');
function closureAt(report) {
  if (report?.version===2) return report.actualEnd;
  if (report?.version===3 || report?.version===4) return report.administrativeClosedAt;
  return null;
}
function eligible(report) {
  const end=closureAt(report);
  return Number.isFinite(end) && end >= DELIVERY_CUTOFF_MS;
}
function sameClosure(t, report) {
  return eligible(report) && millis(t?.finishedAt)===closureAt(report);
}
function matchesClosure(t, report, isTestMode) {
  return canDeliverTournament(t,isTestMode) && sameClosure(t,report);
}
function recipients(t, developer) {
  const ids=[t.creatorUid, ...(Array.isArray(t.adminUids) ? t.adminUids : []),
    ...(Array.isArray(t.coHosts) ? t.coHosts.filter(c=>c && c.status==='active').map(c=>c.uid) : []), developer];
  return [...new Set(ids.filter(x=>typeof x==='string' && x.length && !x.includes('/')))].sort();
}
function modeFor(bytes, count) {
  return bytes <= 600*1024 && Math.ceil(bytes/3)*4*Math.min(count,BATCH) <= 8*1024*1024 ? 'attachment' : 'link';
}
function canDeliverTournament(t, isTestMode = x => !!x.testModeEnabled) {
  return !!t && !t.isSandbox && !isTestMode(t) && !t.notificationsMuted && t.status === 'finished';
}
function allowed(t, uid, developer, isTestMode) {
  return canDeliverTournament(t, isTestMode) && recipients(t, developer).includes(uid);
}
// Dependências injetadas para testes sem envio real.
async function deliver({db,auth,tid,initial,developer,isSynthetic,render,serverTimestamp,isTestMode}) {
  if (!eligible(initial?.report)) return;
  const root=db.collection('tournaments').doc(tid), reports=root.collection('finalReports');
  const master=reports.doc('delivery');
  let state=(await master.get()).data();
  if (!state) {
    const t=(await root.get()).data();
    if (!matchesClosure(t, initial.report, isTestMode)) return;
    const ids=recipients(t,developer);
    if (ids.length>4000) throw new Error('Destinatários excedem o limite operacional');
    const pdf=await render({name:t.name,report:initial.report,highlights:initial.highlights});
    await db.runTransaction(async tx=>{
      const [r,m]=await Promise.all([tx.get(root),tx.get(master)]);
      if(m.exists || !matchesClosure(r.data(), initial.report, isTestMode)) return;
      const current=await tx.get(reports.doc('current'));
      if(!current.exists || current.data()?.fingerprint!==initial.fingerprint) return;
      tx.create(master,{fingerprint:initial.fingerprint, name:String(t.name||'Torneio').slice(0,120),
        report:initial.report,highlights:initial.highlights,ids:recipients(r.data(),developer),
        mode:modeFor(pdf.length,recipients(r.data(),developer).length),createdAt:serverTimestamp()});
    });
    state=(await master.get()).data();
  }
  if(!state || state.complete || !sameClosure((await root.get()).data(),state.report)) return;
  const pdf=state.mode==='attachment' ? await render(state) : null;
  const fingerprint=state.fingerprint;
  for(let i=0;i<state.ids.length;i+=BATCH) {
    const marker=reports.doc('delivery-batch-'+Math.floor(i/BATCH));
    if((await marker.get()).exists) continue;
    const ids=state.ids.slice(i,i+BATCH), accounts=new Map();
    for(let j=0;j<ids.length;j+=100) {
      const result=await auth.getUsers(ids.slice(j,j+100).map(uid=>({uid})));
      for(const u of result.users) if(!u.disabled && u.emailVerified && u.email && !isSynthetic(u.email)) accounts.set(u.uid,u.email);
    }
    await db.runTransaction(async tx=>{
      const [r,m,b]=await Promise.all([tx.get(root),tx.get(master),tx.get(marker)]);
      if(!m.exists || b.exists || !matchesClosure(r.data(), m.data().report, isTestMode)) return;
      const refs=ids.map(uid=>db.collection('users').doc(uid));
      const profiles=await tx.getAll(...refs);
      let queued=0;
      for(let k=0;k<ids.length;k++) {
        const uid=ids[k], p=profiles[k].data(), email=accounts.get(uid);
        if(!email || !p || p.notifyEmail===false || !allowed(r.data(),uid,developer,isTestMode)) continue;
        const link='https://scoreplace.app/#bracket/'+encodeURIComponent(tid);
        const message={subject:'Relatório final do torneio · ScorePlace',
          text:'Seu relatório final está disponível no ScorePlace. '+link};
        if(m.data().mode==='attachment' && pdf) message.attachments=[{filename:'scoreplace-relatorio.pdf',content:pdf.toString('base64'),encoding:'base64',contentType:'application/pdf'}];
        const mailId='final-report-'+hash(tid+'|'+fingerprint+'|'+uid);
        tx.create(db.collection('mail').doc(mailId),{to:email,message});
        queued++;
      }
      tx.create(marker,{queued,createdAt:serverTimestamp()});
    });
  }
  // Lotes suprimidos por silenciamento não são reabertos após a conclusão.
  await db.runTransaction(async tx=>{
    const [r,m]=await Promise.all([tx.get(root),tx.get(master)]);
    if(m.exists && !m.data().complete && sameClosure(r.data(),m.data().report))
      tx.update(master,{complete:true});
  });
}
module.exports={eligible,recipients,modeFor,allowed,deliver};
