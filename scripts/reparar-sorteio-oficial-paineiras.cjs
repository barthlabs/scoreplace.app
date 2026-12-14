#!/usr/bin/env node
'use strict';

// Correção administrativa de escopo fechado. A prévia privada contém backup e
// hashes de cada documento; a aplicação recusa qualquer alteração concorrente.
const fs=require('node:fs');
const crypto=require('node:crypto');
const {createRequire}=require('node:module');
const req=createRequire(__dirname+'/../functions/package.json');
const admin=req('firebase-admin');
const W=require('../functions-autodraw/draw-core')._window;
const {fingerprint}=require('../functions-autodraw/tournament-rehearsal');
const EXPECTED_ID_SHA='f3635043aff4788158c8286dba178d7cc54982a1529ca5649d01292c4a534d01';
const [mode,file,ID,...rest]=process.argv.slice(2);
if(!['--preview','--apply'].includes(mode)||!file||!ID||rest.length||
   crypto.createHash('sha256').update(ID).digest('hex')!==EXPECTED_ID_SHA)
  throw Error('uso: --preview|--apply ARQUIVO_PRIVADO ID_DO_TORNEIO_AUTORIZADO');
const key=s=>String(s||'').trim().normalize('NFKC').toLocaleLowerCase('pt-BR');
const clone=x=>structuredClone(x);
const hash=x=>fingerprint(x);
const source=m=>[m.category,Number(m.groupIdx)].join('\u0000');
const gameNumber=m=>Number(m.scheduledGameNumber||m._gameNum);

function signature(t){
  const eng=W._phasesEngine,cfg=eng.projectPhaseCfg(t.phases[1],t,1);
  const phase={kind:cfg.kind,source:cfg.source?{type:cfg.source.type,scope:cfg.source.scope,
    rankingBasis:cfg.source.rankingBasis,mapping:cfg.source.mapping}:null,
    officialGroupBracketOrder:cfg.officialGroupBracketOrder,
    officialGroupBracketGroupOrder:cfg.officialGroupBracketGroupOrder,
    officialGroupBracketOverrides:cfg.officialGroupBracketOverrides,
    fixedPairs:cfg.fixedPairs,pairingStrategy:cfg.pairingStrategy,
    bracketSeeding:cfg.bracketSeeding,grandFinal:cfg.grandFinal,
    politicaDaChave:cfg.politicaDaChave,bracketType:cfg.bracketType,
    surplusResolution:cfg.surplusResolution};
  return crypto.createHash('sha256').update(JSON.stringify({phase,groups:eng.prevPhaseGroups(t).map(g=>
    [String(g.category||g.categoryName||''),String(g.name||g.label||'')])})).digest('hex');
}

function plan(root,docs,inscritos,registrations){
  if(root._nJogos!==119||root._nPartes?.matches!==119||root.currentPhaseIndex!==0||
     root.drawCheckpoint||root.phaseBracketPlanVersion!==1||
     !Array.isArray(root.phaseBracketPlanV1?.matches)||root.phaseBracketPlanV1.matches.length!==29||
     docs.length!==119||inscritos.length!==120)throw Error('Escopo do torneio mudou.');
  const groupDocs=docs.filter(d=>d.data.jogo?.phaseIndex===0),elimDocs=docs.filter(d=>d.data.jogo?.phaseIndex===1);
  if(groupDocs.length!==90||elimDocs.length!==29||groupDocs.some(d=>{
    const m=d.data.jogo;return m.winner!=null||m.courtCalledAt||m.startedAt||m.endedAt||
      m.scoreP1!=null||m.scoreP2!=null||m.resultStatus||m.status==='in_progress';
  }))throw Error('Há jogo fora do escopo ou já iniciado.');
  const people=new Map(),usedIds=new Set();
  for(const doc of inscritos){const p=doc.data.item||{},cat=String(p.category||p.categories?.[0]||''),name=key(p.displayName||p.name);
    if(!cat||!name||!p.manualParticipantId||usedIds.has(p.manualParticipantId)||people.has(cat+'\u0000'+name))
      throw Error('Elenco espelhado ausente ou ambíguo.');
    usedIds.add(p.manualParticipantId);people.set(cat+'\u0000'+name,p);
  }
  const uidByManual=new Map();
  for(const doc of registrations){const r=doc.data;if(!r.manualParticipantId)continue;
    if(uidByManual.has(r.manualParticipantId))throw Error('Inscrição manual duplicada.');
    uidByManual.set(r.manualParticipantId,r.participantUid||null);
  }
  const official=root.officialGroupsByCategory,names=root.officialGroupNamesByCategory;
  if(!official||!names)throw Error('Sorteio oficial ausente.');
  const groups=new Map(),allNames=new Set();
  for(const [cat,rows] of Object.entries(official)){
    if(!Array.isArray(rows)||!Array.isArray(names[cat])||names[cat].length!==rows.length)throw Error('Grupos oficiais incompletos.');
    rows.forEach((row,idx)=>{const members=row.players||row;
      if(!Array.isArray(members)||members.length!==4||!names[cat][idx])throw Error('Quarteto oficial inválido.');
      const entries=members.map(name=>{const p=people.get(cat+'\u0000'+key(name));
        if(!p||allNames.has(cat+'\u0000'+key(name)))throw Error('Posição oficial sem inscrição única.');
        allNames.add(cat+'\u0000'+key(name));return p;});
      groups.set([cat,idx].join('\u0000'),{cat,idx,name:names[cat][idx],entries});
    });
  }
  if(groups.size!==30||allNames.size!==120||people.size!==120)throw Error('Cobertura oficial incompleta.');
  const byGroup=new Map();groupDocs.forEach(d=>{const k=source(d.data.jogo);if(!byGroup.has(k))byGroup.set(k,[]);byGroup.get(k).push(d);});
  if(byGroup.size!==groups.size)throw Error('Trincas não correspondem aos grupos oficiais.');
  const namesOldToNew=new Map(),changed=new Map();
  const pairings=[[[0,1],[2,3]],[[0,2],[1,3]],[[0,3],[1,2]]];
  for(const [k,g] of groups){const trio=(byGroup.get(k)||[]).slice().sort((a,b)=>gameNumber(a.data.jogo)-gameNumber(b.data.jogo));
    if(trio.length!==3||new Set(trio.map(d=>gameNumber(d.data.jogo))).size!==3||
      trio.some((d,i)=>!Number.isInteger(gameNumber(d.data.jogo))||!d.data.jogo.label?.endsWith('Jogo '+(i+1))))
      throw Error('Ordem dos jogos do grupo diverge.');
    const old=trio[0].data.jogo.groupName,newName=g.cat+' · '+g.name;
    if(trio.some(d=>d.data.jogo.groupName!==old))throw Error('Rótulo antigo do grupo diverge.');
    namesOldToNew.set(old,newName);
    trio.forEach((d,i)=>{const m=clone(d.data.jogo),pair=pairings[i];
      function side(indices){const entries=indices.map(n=>g.entries[n]);return {names:entries.map(p=>p.displayName||p.name),
        slots:entries.map(p=>'manual:'+p.manualParticipantId),uids:entries.map(p=>uidByManual.get(p.manualParticipantId)||null)};}
      const a=side(pair[0]),b=side(pair[1]);
      Object.assign(m,{groupName:newName,label:g.name+' • Rodada 1 • Jogo '+(i+1),
        team1:a.names,team2:b.names,p1:a.names.join(' / '),p2:b.names.join(' / '),
        team1SlotIds:a.slots,team2SlotIds:b.slots,team1Uids:a.uids,team2Uids:b.uids});
      changed.set(d.id,{...d.data,jogo:m});
    });
  }
  if(namesOldToNew.size!==30)throw Error('Nomes antigos dos grupos não são únicos.');
  const nextRoot={...root,phaseBracketPlanV1:clone(root.phaseBracketPlanV1)};
  const replaceSources=m=>{const out=clone(m);for(const field of ['p1GroupSource','p2GroupSource']){
    if(out[field]){if(!namesOldToNew.has(out[field]))throw Error('Fonte eliminatória não corresponde a grupo oficial.');out[field]=namesOldToNew.get(out[field]);}}
    return out;};
  nextRoot.phaseBracketPlanV1.matches=nextRoot.phaseBracketPlanV1.matches.map(replaceSources);
  for(const d of elimDocs)changed.set(d.id,{...d.data,jogo:replaceSources(d.data.jogo)});
  const before={...root,matches:docs.map(d=>d.data.jogo)};
  if(signature(before)!==root.phaseBracketPlanV1.signature)throw Error('Assinatura anterior da chave diverge.');
  nextRoot.matches=docs.map(d=>changed.get(d.id).jogo);
  nextRoot.phaseBracketPlanV1.signature=signature(nextRoot);
  delete nextRoot.matches;
  return {rootPatch:{phaseBracketPlanV1:nextRoot.phaseBracketPlanV1},changed,
    summary:{groups:groups.size,groupGames:groupDocs.length,eliminationGames:elimDocs.length,
      originalSignature:root.phaseBracketPlanV1.signature,newSignature:nextRoot.phaseBracketPlanV1.signature}};
}

function stateHash(state){return hash({root:{data:state.root.data(),version:state.root.updateTime.toMillis()},
  docs:state.docs.map(d=>({id:d.id,data:d.data,version:d.version})),
  inscritos:state.inscritos.map(d=>({id:d.id,data:d.data,version:d.version})),
  registrations:state.registrations.map(d=>({id:d.id,data:d.data,version:d.version}))});}

const identity=JSON.parse(fs.readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,'utf8'));
if(identity.project_id!=='scoreplace-app'||!identity.private_key)throw Error('Credencial fora do projeto.');
admin.initializeApp({credential:admin.credential.cert(identity),projectId:'scoreplace-app'});
const db=admin.firestore(),ref=db.collection('tournaments').doc(ID);
async function load(tx){const get=r=>tx?tx.get(r):r.get();
  const [root,matches,inscritos,registrations]=await Promise.all([get(ref),get(ref.collection('matches')),
    get(ref.collection('inscritos')),get(ref.collection('registrations'))]);
  if(!root.exists||root.id!==ID)throw Error('Torneio alvo ausente.');
  const map=s=>s.docs.map(d=>({id:d.id,data:d.data(),version:d.updateTime.toMillis()})).sort((a,b)=>a.id.localeCompare(b.id));
  return {root,docs:map(matches),inscritos:map(inscritos),registrations:map(registrations)};
}
(async()=>{
  if(mode==='--preview'){
    const state=await load(),built=plan(state.root.data(),state.docs,state.inscritos,state.registrations);
    const preview={schema:1,tournamentId:ID,authorization:'Pedido do proprietário nesta conversa e resposta siga após auditoria dos 90 jogos',
      stateHash:stateHash(state),rootVersion:state.root.updateTime.toMillis(),
      documentHashes:state.docs.map(d=>({id:d.id,version:d.version,hash:hash(d.data)})),
      changes:[...built.changed].map(([id,data])=>({id,fields:Object.keys(data.jogo).filter(k=>
        hash(data.jogo[k])!==hash(state.docs.find(d=>d.id===id).data.jogo[k]))})),summary:built.summary};
    fs.writeFileSync(file,JSON.stringify(preview,null,2),{mode:0o600,flag:'wx'});
    fs.writeFileSync(file+'.backup.json',JSON.stringify({root:state.root.data(),rootVersion:preview.rootVersion,
      matches:state.docs,inscritos:state.inscritos,registrations:state.registrations},null,2),{mode:0o600,flag:'wx'});
    console.log(JSON.stringify({preview:file,...built.summary,changedDocuments:built.changed.size}));return;
  }
  const preview=JSON.parse(fs.readFileSync(file,'utf8'));
  if(preview.tournamentId!==ID||preview.schema!==1||preview.documentHashes?.length!==119)throw Error('Prévia inválida.');
  const audit=db.collection('tournamentAdminCorrections').doc(ID).collection('operations').doc(preview.stateHash);
  const result=await db.runTransaction(async tx=>{
    const [state,receipt]=await Promise.all([load(tx),tx.get(audit)]);
    if(receipt.exists)throw Error('Operação já aplicada.');
    if(stateHash(state)!==preview.stateHash||state.root.updateTime.toMillis()!==preview.rootVersion||
      state.docs.some((d,i)=>d.id!==preview.documentHashes[i].id||d.version!==preview.documentHashes[i].version||hash(d.data)!==preview.documentHashes[i].hash))
      throw Error('Prévia obsoleta; nenhuma alteração foi feita.');
    const built=plan(state.root.data(),state.docs,state.inscritos,state.registrations);
    if(hash(built.summary)!==hash(preview.summary)||built.changed.size!==preview.changes.length)throw Error('Plano diverge da prévia.');
    for(const [id,data] of built.changed)tx.set(ref.collection('matches').doc(id),data);
    tx.update(ref,{...built.rootPatch,_phaseReadCertificate:admin.firestore.FieldValue.delete()});
    const value={schema:1,tournamentId:ID,authorization:preview.authorization,beforeHash:preview.stateHash,
      afterSignature:built.summary.newSignature,groupGames:90,eliminationGames:29,at:admin.firestore.FieldValue.serverTimestamp()};
    tx.create(audit,value);return value;
  });
  const post=await load(),postPlan=post.root.data();
  if(post.docs.length!==119||postPlan.phaseBracketPlanV1.signature!==result.afterSignature||
    post.docs.filter(d=>d.data.jogo?.phaseIndex===0).length!==90)throw Error('Pós-conferência falhou.');
  const verified=plan(postPlan,post.docs,post.inscritos,post.registrations);
  if([...verified.changed].some(([id,data])=>hash(data)!==hash(post.docs.find(d=>d.id===id).data))||
      verified.summary.newSignature!==result.afterSignature)
    throw Error('Os jogos persistidos não reproduzem as quatro posições oficiais.');
  fs.writeFileSync(file+'.receipt.json',JSON.stringify({applied:true,tournamentId:ID,beforeHash:result.beforeHash,
    afterSignature:result.afterSignature,postRootVersion:post.root.updateTime.toMillis()},null,2),{mode:0o600,flag:'wx'});
  console.log(JSON.stringify({applied:true,groupGames:90,eliminationGames:29,verified:true}));
})().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>db.terminate());

module.exports={plan,signature};
