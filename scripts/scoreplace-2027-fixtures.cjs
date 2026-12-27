'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
async function buildViews() {
const {window:W}=require('../tests/render-harness');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
vm.runInContext(read('js/views/dashboard.js'),W);
W.AppStore.currentUser={uid:'fixture-ana',displayName:'Ana Silva'};
W.AppStore.tournaments=[];
W.AppStore.getVisibleTournaments=()=>[];
W.AppStore.getMyOrganized=()=>[];
W.AppStore.getMyParticipations=()=>[];
const capture=route=>{
 W.location.hash=route;
 const container={innerHTML:'',querySelector:()=>null};
 W.renderDashboard(container);
 return container.innerHTML;
};
const views={inicio:capture('#dashboard'),torneios:capture('#meus-torneios')};
assert.match(views.inicio,/sp-home-hero/);
assert.match(views.torneios,/Criar novo torneio/);
const fixture={id:'fixture-t',name:'Super 8 de teste',sport:'Beach Tennis',status:'open',
 participants:[],creatorUid:'fixture-ana',isPublic:true};
W.AppStore.tournaments=[fixture];
W.AppStore.getVisibleTournaments=()=>[fixture];
W.AppStore.getMyOrganized=()=>[fixture];
W.AppStore.getMyParticipations=()=>[fixture];
W.AppStore.publicDiscovery=[fixture];
W._dashFilter='explorar';
views.torneiosComDados=capture('#meus-torneios');
assert.match(views.torneiosComDados,/Super 8 de teste/);

const list={innerHTML:''};
W.document.getElementById=id=>id==='notif-list'?list:null;
W.FirestoreDB={
 getNotifications:async()=>[{_id:'fixture-notif',type:'result',read:true,
  message:'Ana confirmou o resultado',createdAt:Date.now(),
  scoreboard:{p1:'Renata Esberard / Adriana Xu',p2:'Mariana Ciocci / Arnaldo Menezes',
    sets:[{p1:6,p2:4},{p1:4,p2:6},{p1:10,p2:8,superTiebreak:true}],winner:'p1'}}],
 getUnreadNotifications:async()=>[],getUnreadNotificationCount:async()=>0
};
W.ScoreplaceNotificationScore=require('../js/domain/notification-score.js');
vm.runInContext(read('js/views/notifications-view.js'),W);
 W.renderNotifications({innerHTML:''});
 await new Promise(r=>setImmediate(r));
 views.notificacoes=list.innerHTML;
 assert.match(views.notificacoes,/sp-notif-score/);
 return views;
}
module.exports={buildViews};
