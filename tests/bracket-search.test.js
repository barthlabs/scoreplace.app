/* BUSCA NAS CHAVES — filtro DOM dos cards de jogo. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const ROOT=path.join(__dirname,'..');
let pass=0,fail=0; function ok(c,m){if(c)pass++;else{fail++;console.error('  ✗',m);}}

// DOM mínimo: cards com data-players dentro de colunas, e um BOX DE GRUPO envolvendo uma
// coluna (v1.6.86 — é essa profundidade que o bug do print vivia: o pai imediato sumia e o
// box do grupo, com cabeçalho/botões/classificação, ficava de pé).
function mkEl(attrs, parent){
  const el={ style:{}, dataset:{}, parentElement:parent||null, children:[],
    getAttribute:(k)=>attrs[k],
    closest:function(selector){
      for(let node=this;node;node=node.parentElement){
        if(selector==='[data-group-code]' && node.getAttribute('data-group-code')) return node;
      }
      return null;
    },
    // qualquer seletor de card → TODOS os descendentes com data-players
    querySelectorAll:function(){
      const out=[]; (function walk(n){ n.children.forEach(c=>{ if(c.getAttribute('data-players')!==undefined) out.push(c); walk(c); }); })(this);
      return out;
    }};
  if(parent) parent.children.push(el);
  return el;
}
const groupBox=mkEl({'data-group-box':'1'});
const colA=mkEl({},groupBox), colB=mkEl({});
const cards=[
  mkEl({'data-players':'José Silva | Ana','data-match-num':'167'},colA),
  mkEl({'data-players':'Bruno / Carla | Bruno | Carla','data-match-num':'168'},colA),
  mkEl({'data-players':'Dinho 168 | Elza','data-match-num':'169'},colB),
];
const empty={style:{}};
const input={value:''};
const sandbox={window:null,document:{
  getElementById:(id)=>id==='bracket-search'?input:(id==='bracket-search-empty'?empty:null),
  querySelectorAll:()=>cards },console};
sandbox.window=sandbox; vm.createContext(sandbox);
// carrega só as 2 funções do fim do bracket.js
const src=fs.readFileSync(path.join(ROOT,'js','views','bracket.js'),'utf8');
const headerStart=src.indexOf('window._bracketHeaderFilterButtons = function');
const headerEnd=src.indexOf('window._bracketSyncHeaderFilterButtons = function',headerStart);
vm.runInContext(src.slice(headerStart,headerEnd),sandbox,{filename:'bracket-header-filters'});
sandbox.window.AppStore={currentUser:{uid:'user'}};
sandbox.window._collectAllMatches=t=>t.matches||[];
sandbox.window._userTeamInMatch=(t,m,u)=>m.p1Uid===u.uid?1:m.p2Uid===u.uid?2:0;
sandbox.window._bracketIsPendingMatch=m=>!m.winner;
const header=sandbox.window._bracketHeaderFilterButtons;
const withGame={matches:[{id:'j1',p1Uid:'user',p2Uid:'outro'}]};
const withoutGame={matches:[{id:'j1',p1Uid:'outro',p2Uid:'outra'}]};
ok(/Jogos pendentes[\s\S]*?sp-pending-count">1<\/strong><\/button>[\s\S]*?Só meus jogos<\/button>/.test(header(true,true,withGame)),'organizador vê contagem dentro do botão e os dois filtros na ordem correta');
ok(/sp-pending-count">0<\/strong>/.test(header(true,true,{matches:[{winner:'Ana'}]})),'botão mostra zero quando não há jogo pendente');
ok(!/Jogos pendentes/.test(header(false,true,withGame)) && /Só meus jogos/.test(header(false,true,withGame)),'participante que joga não vê o filtro administrativo');
ok(/Jogos pendentes/.test(header(true,true,withoutGame)) && !/Só meus jogos/.test(header(true,true,withoutGame)),'organizador sem jogo não vê Só meus jogos');
ok(header(false,true,withoutGame)==='','pessoa sem jogo não vê filtros de jogos');
ok(header(true,false)==='','sem sorteio não mostra filtros de jogos');
const pendingStart=src.indexOf('window._bracketIsPendingMatch = function');
const pendingEnd=src.indexOf('window._togglePendingMatches = function',pendingStart);
vm.runInContext(src.slice(pendingStart,pendingEnd),sandbox,{filename:'bracket-pending-match'});
const pending=sandbox.window._bracketIsPendingMatch;
ok(pending({p1:'Ana',p2:'Bia'}),'dois confrontantes definidos, sem vencedor: pendente');
ok(pending({p1:'Ana',p2:'Bia',pendingResult:{score:'6-4'}}),'placar proposto ainda não definitivo: pendente');
ok(!pending({p1:'Ana',p2:'Bia',winner:'Ana'}),'resultado definitivo não é pendente');
ok(!pending({p1:'Ana',p2:'Bia',draw:true}),'empate definitivo não é pendente');
ok(!pending({p1:'Ana',p2:'TBD'}),'oponente da fase anterior indefinido não é pendente');
ok(!pending({p1:'Ana',p2:'Vencedor do jogo 186'}),'referência de origem não é confronto definido');
ok(!pending({p1:'Ana',p2:'Bia',isBye:true}),'BYE não é jogo pendente');
ok(pending({p1:'',p1Uid:'uid-a',p2:'Bia'}),'UID canônico basta para definir um lado sem nome hidratado');
ok(!pending({p1:'',team1Uids:[],p2:'Bia'}),'lista vazia de UIDs não define adversário');
const toggleStart=src.indexOf('window._togglePendingMatches = function');
const toggleEnd=src.indexOf('window._toggleMyMatches = function',toggleStart);
let focused=0, filtered=0, revealed=[];
let pendingOperationalFocus=0;
const body={style:{},parentElement:null};
const pendingSearch={value:'inga'};
const pendingClear={style:{display:'block'}};
const pendingCard={style:{},parentElement:body,
  getBoundingClientRect:()=>({top:90,bottom:160}),scrollIntoView:()=>{focused++;}};
const toggleSandbox={window:null,document:{body,
  querySelectorAll:()=>[pendingCard],getElementById:(id)=>id==='bracket-search'?pendingSearch:(id==='bracket-search-clear'?pendingClear:null)},
  requestAnimationFrame:(fn)=>fn(),setTimeout:(fn)=>fn(),
  _applyMyMatchesFilter:()=>{filtered++;}};
toggleSandbox.window=toggleSandbox;
toggleSandbox.window._filterBarState={chaves:{search:'inga'}};
toggleSandbox.window._bracketSyncHeaderFilterButtons=()=>{};
toggleSandbox.window._bracketTabsRevealFilteredMatch=(kind)=>revealed.push(kind);
toggleSandbox.window._bracketOperationalRootForCard=()=>({});
toggleSandbox.window._bracketFocusOperationalCard=()=>{ pendingOperationalFocus++; };
vm.createContext(toggleSandbox);
const clearStart=src.indexOf('function _bracketClearSearchForHeaderFilter()');
vm.runInContext(src.slice(clearStart,toggleEnd),toggleSandbox,{filename:'bracket-pending-toggle'});
toggleSandbox.window._togglePendingMatches(true);
ok(toggleSandbox.window._showOnlyPendingMatches===true && filtered===1 && pendingOperationalFocus===1 && focused===0,
  'ativar pendentes aplica o filtro e leva ao primeiro jogo visível');
ok(revealed[0]==='pending','ativar pendentes abre a aba do primeiro jogo pendente');
ok(pendingSearch.value==='' && toggleSandbox.window._filterBarState.chaves.search==='' && pendingClear.style.display==='none',
  'ativar pendentes limpa input, estado persistido e botão de limpar');
pendingSearch.value='nova busca'; toggleSandbox.window._filterBarState.chaves.search='nova busca';
toggleSandbox.window._togglePendingMatches(false);
ok(pendingSearch.value==='nova busca' && toggleSandbox.window._filterBarState.chaves.search==='nova busca',
  'desligar pendentes preserva a busca feita depois da ativação');
const mineStart=src.indexOf('window._toggleMyMatches = function');
const mineEnd=src.indexOf('// ── PINTAR EM ETAPAS',mineStart);
vm.runInContext(src.slice(mineStart,mineEnd),toggleSandbox,{filename:'bracket-mine-toggle'});
toggleSandbox.window._bracketEntryTarget=()=>pendingCard;
let operationalFocus=0;
toggleSandbox.window._bracketOperationalRootForCard=()=>({});
toggleSandbox.window._bracketFocusOperationalCard=()=>{ operationalFocus++; };
toggleSandbox.window._showOnlyPendingMatches=true;
toggleSandbox.window._toggleMyMatches(true);
ok(pendingSearch.value==='' && toggleSandbox.window._filterBarState.chaves.search==='' && pendingClear.style.display==='none',
  'ativar Só meus jogos também limpa a busca anterior por completo');
ok(toggleSandbox.window._showOnlyMyMatches===true && toggleSandbox.window._showOnlyPendingMatches===false && revealed.at(-1)==='mine',
  'Só meus jogos desliga pendentes e abre a aba do jogo do usuário');
ok(operationalFocus===1,
  'Só meus jogos alinha o card abaixo das abas e do cabeçalho fixo da rodada');
toggleSandbox.window._togglePendingMatches(true);
ok(toggleSandbox.window._showOnlyPendingMatches===true && toggleSandbox.window._showOnlyMyMatches===false,
  'voltar aos pendentes desliga Só meus jogos');

// Ouro/Prata em abas: o filtro tem que revelar a aba que contém o jogo,
// senão os cards certos ficam atrás de uma seção `hidden` e parecem sumir.
const revealStart=src.indexOf('window._bracketTabsRevealFilteredMatch = function');
const revealEnd=src.indexOf('function _applyMyMatchesFilter()',revealStart);
const tabCalls=[];
const tabCard=(category,pending)=>({style:{display:''},getAttribute:(k)=>({
  'data-bracket-tab-gender':'', 'data-bracket-tab-category':category,
  'data-bracket-tab-round':'2', 'data-my-pending':pending?'1':'0'
})[k]});
const ownCards=[tabCard('Ouro',false),tabCard('Prata',true)];
let hasRoundTabs='1';
const tabRoot={getAttribute:(k)=>({'data-tournament-id':'torneio','data-bracket-round-tabs':hasRoundTabs})[k],
  querySelectorAll:(sel)=>sel.includes('data-my-match')?ownCards:[ownCards[1]]};
const tabSandbox={window:null,document:{querySelector:(sel)=>sel==='[data-bracket-tabs-root]'?tabRoot:null},
  _bracketTabsApply:(...args)=>tabCalls.push(args)};
tabSandbox.window=tabSandbox;
tabSandbox.window._bracketTabState={torneio:{gender:'',category:'Ouro',round:'1'}};
vm.createContext(tabSandbox);
vm.runInContext(src.slice(revealStart,revealEnd),tabSandbox,{filename:'bracket-reveal-filtered-tab'});
tabSandbox.window._bracketTabsRevealFilteredMatch('mine');
ok(tabCalls.length===1 && tabCalls[0][2]==='Prata' && tabCalls[0][3]==='2',
  'Só meus jogos abre Prata e a rodada do próximo jogo próprio, mesmo partindo de Ouro');
tabSandbox.window._bracketTabState.torneio={gender:'',category:'Prata',round:'2'};
tabSandbox.window._bracketTabsRevealFilteredMatch('pending');
ok(tabCalls.length===1,'aba já correta não é remontada ao aplicar pendentes');
hasRoundTabs='0';
tabSandbox.window._bracketTabState.torneio={gender:'',category:'Prata',round:''};
tabSandbox.window._bracketTabsRevealFilteredMatch('mine');
ok(tabCalls.length===1,'sem abas de rodada, round do card não remonta a categoria já selecionada');
// Clique em aba limpa a busca; navegação programática do painel conserva a
// consulta até que seu próprio fluxo decida limpá-la.
const manualInput={value:'Tanaka'}, manualClear={style:{display:''}};
const manualTabRoot={_bracketCompactByGender:{fem:['Fem C'],masc:['Masc C']},
  getAttribute:(key)=>key==='data-tournament-id'?'torneio':null};
const manualTabCalls=[];
let manualFilterCalls=0;
const manualTabSandbox={window:null,document:{
  getElementById:(id)=>id==='bracket-search'?manualInput:id==='bracket-search-clear'?manualClear:null,
  querySelectorAll:(selector)=>selector==='[data-bracket-tabs-root]'?[manualTabRoot]:[]
},_bracketTabsApply:(...args)=>manualTabCalls.push(args)};
manualTabSandbox.window=manualTabSandbox;
manualTabSandbox.window._filterBarState={chaves:{search:'Tanaka'}};
manualTabSandbox.window._bracketTabState={torneio:{gender:'fem',category:'Fem C'}};
manualTabSandbox.window._bracketApplyFilter=()=>{manualFilterCalls++;};
vm.createContext(manualTabSandbox);
vm.runInContext(src.slice(clearStart,toggleStart),manualTabSandbox,{filename:'bracket-clear-search'});
const manualSelectStart=src.indexOf('window._bracketSelectCategoryTab = function');
const manualSelectEnd=src.indexOf('// A faixa de abas pode existir',manualSelectStart);
vm.runInContext(src.slice(manualSelectStart,manualSelectEnd),manualTabSandbox,{filename:'bracket-manual-tabs'});
manualTabSandbox.window._bracketSelectCategoryTab('torneio','fem','Fem C');
ok(manualInput.value==='Tanaka' && manualTabSandbox.window._filterBarState.chaves.search==='Tanaka',
  'seleção programática de aba preserva a consulta');
manualTabSandbox.window._bracketManualSelectCategoryTab('torneio','fem','Fem C');
ok(manualInput.value==='' && manualTabSandbox.window._filterBarState.chaves.search==='' && manualClear.style.display==='none' && manualFilterCalls===2,
  'clique manual na aba limpa input, estado e botão antes de reaplicar o filtro');
manualInput.value='Tanaka'; manualTabSandbox.window._filterBarState.chaves.search='Tanaka'; manualClear.style.display='';
manualTabSandbox.window._bracketCompactSelectGender('torneio','masc');
ok(manualInput.value==='' && manualTabCalls.at(-1)[1]==='masc',
  'clique na aba principal compacta limpa a busca e abre o gênero escolhido');
manualInput.value='Tanaka'; manualTabSandbox.window._filterBarState.chaves.search='Tanaka'; manualClear.style.display='';
manualTabSandbox.window._bracketCompactSelectCode('torneio','C');
ok(manualInput.value==='' && manualTabSandbox.window._filterBarState.chaves.search==='' && manualClear.style.display==='none',
  'clique na aba compacta de categoria também limpa a busca');
const i=src.indexOf('window._bracketNorm = function');
vm.runInContext(src.slice(src.indexOf('function _bracketSchedulePosition('),
  src.indexOf('function _bracketGroupsInOrder(')),sandbox,{filename:'bracket-schedule-position'});
vm.runInContext(src.slice(i),sandbox,{filename:'bracket-filter'});
const F=sandbox.window._bracketApplyFilter;
const emptyRoot={querySelector:(sel)=>sel==='[data-chave-lote]'?{}:null};
let mountedEmptyLots=0;
const blankSandbox={window:null,document:{body:emptyRoot,
  getElementById:(id)=>id==='bracket-search'?{value:''}:id==='view-container'?emptyRoot:null,
  querySelectorAll:()=>[]},console};
blankSandbox.window=blankSandbox;
blankSandbox.window._chaveMontaTudo=()=>{mountedEmptyLots++;};
vm.createContext(blankSandbox);
vm.runInContext(src.slice(i),blankSandbox,{filename:'bracket-blank-recovery'});
blankSandbox.window._bracketApplyFilter();
ok(mountedEmptyLots===1,'chave vazia sem filtro monta os lotes adiados para recuperar os jogos');
let automaticTabChanges=0;
sandbox.window._bracketTabsRevealSearch=()=>{ automaticTabChanges++; };

// O filtro não pode depender só deste DOM de mentira: o renderizador real do
// card precisa expor o número operacional que a busca consulta.
const realCardStart=src.indexOf('<div id="card-${m.id}" class="sp-match-card"');
const realCardStyle=src.indexOf(' style="scroll-margin-top:',realCardStart);
ok(realCardStart>=0 && realCardStyle>realCardStart &&
  src.slice(realCardStart,realCardStyle).includes('data-match-num="${matchNum != null ? matchNum : \'\'}"'),
  'o card real escreve data-match-num com o número do jogo');

function vis(){return cards.map(c=>c.style.display!=='none');}

input.value=''; F();
ok(vis().every(Boolean),'sem busca: todos visíveis');
ok(empty.style.display==='none','sem busca: slot vazio escondido');

input.value='bru'; F();
ok(JSON.stringify(vis())==='[false,true,false]','trecho "bru" mostra só o card do Bruno — '+JSON.stringify(vis()));
ok(colB.style.display==='none','coluna sem card visível devia sumir');
ok(colA.style.display!=='none','coluna com card visível devia ficar');

input.value='jose'; F();
ok(vis()[0]===true,'acento-insensitive: "jose" devia achar "José"');

input.value='carla'; F();
ok(vis()[1]===true,'membro de dupla devia casar sozinho');
ok(automaticTabChanges===0,'digitar nome não muda a aba selecionada');

cards[1].getAttribute=(k)=>({ 'data-players':'Bruno / Carla | Bruno | Carla',
  'data-team-names':'VORTEX 1', 'data-match-num':'168' })[k];
input.value='vortex'; F();
ok(JSON.stringify(vis())==='[false,true,false]' && automaticTabChanges===0,
  'nome parcial do time filtra o jogo sem mudar Geral/categoria/dia');

// A mesma busca numérica encontra tanto o número operacional do JOGO quanto uma pessoa
// cujo nome contenha os mesmos dígitos; ela não depende do texto visual "JOGO 168".
input.value='168'; F();
ok(JSON.stringify(vis())==='[false,true,true]', '"168" acha o JOGO 168 e pessoa com 168 no nome — '+JSON.stringify(vis()));

input.value='zzz'; F();
ok(vis().every(v=>!v),'busca sem resultado esconde tudo');
ok(empty.style.display==='block','busca sem resultado mostra "Nenhum jogo encontrado"');
// v1.6.86: o BOX DO GRUPO (avô dos cards) some junto. Era esse o bug do print — o pai
// imediato sumia e sobrava o box com cabeçalho, botões e CLASSIFICAÇÃO DO GRUPO.
ok(groupBox.style.display==='none','box de grupo sem NENHUM card casando devia sumir inteiro');

input.value='dinho'; F();
ok(groupBox.style.display==='none','o grupo cujo jogo não casa continua fora da tela');
ok(colB.style.display!=='none','a coluna do card que casou fica');

input.value=''; F();
ok(vis().every(Boolean),'limpar a busca RESTAURA todos os cards');
ok(colB.style.display!=='none','limpar a busca restaura as colunas');
ok(groupBox.style.display!=='none','limpar a busca restaura o box do grupo');

// "Só meus jogos" e a busca decidem JUNTOS o mesmo display (v1.6.86). Antes eram dois
// loops separados e o toggle desfazia a busca.
cards[0].getAttribute=(k)=>({'data-players':'José Silva | Ana','data-match-num':'167','data-my-match':'1'})[k];
cards[1].getAttribute=(k)=>({'data-players':'Bruno / Carla | Bruno | Carla','data-match-num':'168','data-my-match':'0'})[k];
cards[2].getAttribute=(k)=>({'data-players':'Dinho 168 | Elza','data-match-num':'169','data-my-match':'0'})[k];
sandbox.window._showOnlyMyMatches=true; input.value=''; F();
ok(JSON.stringify(vis())==='[true,false,false]','só meus jogos: fica só o card do usuário');
ok(colB.style.display==='none','só meus jogos: coluna sem jogo meu some');
input.value='dinho'; F();
ok(vis().every(v=>!v),'busca + toggle se somam (o jogo do Dinho não é meu)');
ok(empty.style.display==='block','nada sobrando com o toggle ligado mostra o slot vazio');
sandbox.window._showOnlyMyMatches=false; F();
ok(vis()[2]===true,'desligar o toggle NÃO desfaz a busca ativa ("dinho" segue valendo)');
ok(vis()[0]===false && vis()[1]===false,'…e os demais seguem filtrados pela busca');
input.value=''; F();
ok(vis().every(Boolean),'limpar tudo devolve todos os cards');

// O nome aparece em vários jogos: a busca alinha o primeiro resultado abaixo
// da barra fixa; os demais ficam abaixo para rolagem natural.
const searchAttrs=[
  {'data-players':'Ana','data-match-num':'1','data-bracket-complete':'1','data-bracket-pending-match':'0'},
  {'data-players':'Ana','data-match-num':'2','data-bracket-complete':'0','data-bracket-pending-match':'1'},
  {'data-players':'Ana','data-match-num':'3','data-bracket-complete':'0','data-bracket-pending-match':'1'}
];
const originalAttributes=cards.map(c=>c.getAttribute);
cards.forEach((c,i)=>{
  c.getAttribute=(key)=>searchAttrs[i][key];
  c.offsetParent={}; c.offsetHeight=120;
  c.getBoundingClientRect=()=>({top:[700,300,0][i],left:[100,20,0][i],bottom:[820,420,120][i]});
});
cards[2].hidden=true;
ok(sandbox.window._bracketSearchTarget(cards,true,null)===cards[0],
  'busca escolhe o primeiro jogo na ordem da agenda, mesmo se outro card está mais alto na tela');
sandbox.document.documentElement={clientHeight:800};
sandbox.window.getComputedStyle=()=>({getPropertyValue:()=> '120px'});
sandbox.window.innerHeight=800;
sandbox.window.scrollY=0;
const searchScrolls=[];
sandbox.window.scrollTo=(opts)=>searchScrolls.push(opts);
input.value='ana'; F('input');
ok(searchScrolls.length===1 && searchScrolls[0].top===572,
  'busca alinha a primeira ocorrência da agenda abaixo da barra fixa');
ok(vis().every(Boolean), 'todos os jogos correspondentes continuam disponíveis para rolagem manual');
searchScrolls.length=0; F();
ok(searchScrolls.length===0,'refiltro automático não desloca a tela após lançar placar');
searchAttrs[2]['data-bracket-complete']='1'; searchAttrs[2]['data-bracket-pending-match']='0';
ok(sandbox.window._bracketSearchTarget(cards,false,null)===cards[0],
  'a primeira ocorrência continua sendo o alvo mesmo após resultados');
cards[0].getBoundingClientRect=()=>({top:300,left:200});
cards[1].getBoundingClientRect=()=>({top:300,left:20});
ok(sandbox.window._bracketSearchTarget(cards,true,null)===cards[0],
  'mesmo com colunas em posições visuais diferentes, prevalece a primeira ocorrência da agenda');
searchAttrs[0]['data-bracket-scheduled-at']='3000';
searchAttrs[1]['data-bracket-scheduled-at']='1000';
searchAttrs[2]['data-bracket-scheduled-at']='';
ok(sandbox.window._bracketSearchTarget(cards,false,null)===cards[1],
  'horário escolhe o primeiro jogo mesmo quando o DOM apresenta outro card antes');
searchAttrs[1]['data-bracket-scheduled-at']='';
searchAttrs[1]['data-official-call-order']='5';
searchAttrs[2]['data-official-call-order']='1';
ok(sandbox.window._bracketSearchTarget(cards,false,null)===cards[0],
  'jogo sem horário fica depois de qualquer jogo agendado');
searchAttrs[0]['data-bracket-scheduled-at']='';
searchAttrs[0]['data-match-num']='9';
ok(sandbox.window._bracketSearchTarget(cards,false,null)===cards[2],
  'sem horário, a ordem oficial escolhe o primeiro jogo');
searchAttrs[2]['data-official-call-order']='';
searchAttrs[2]['data-scheduled-game-number']='2';
ok(sandbox.window._bracketSearchTarget(cards,false,null)===cards[2],
  'número programado desempata jogos sem ordem oficial');
cards[2].hidden=false;
cards.forEach((c,i)=>{c.getAttribute=originalAttributes[i];});
delete sandbox.window.getComputedStyle;
input.value=''; F();

// A barra completa filtra metadados dos jogos, mas não reordena nem troca a aba.
cards[0].getAttribute=(k)=>({'data-players':'José Silva | Ana','data-match-num':'167','data-bracket-tab-gender':'fem','data-bracket-tab-category':'Fem Light'})[k];
cards[1].getAttribute=(k)=>({'data-players':'Bruno / Carla | Bruno | Carla','data-match-num':'168','data-bracket-tab-gender':'masc','data-bracket-tab-category':'Masc Power'})[k];
cards[2].getAttribute=(k)=>({'data-players':'Dinho 168 | Elza','data-match-num':'169','data-bracket-tab-gender':'fem','data-bracket-tab-category':'Fem Extreme'})[k];
sandbox.window._filterBarState={chaves:{gender:'Fem',skill:'Light'}};
F();
ok(JSON.stringify(vis())==='[true,false,false]','Fem + Light encontra somente o jogo Fem Light');
ok(empty.style.display==='none','um jogo compatível não mostra vazio');
cards[0].hidden=true; F();
ok(empty.style.display==='block' && /outra aba/.test(empty.textContent),'jogo compatível em aba oculta indica outra aba');
cards[0].hidden=false;
sandbox.window._filterBarState.chaves.skill='Power'; F();
ok(vis().every(v=>!v) && empty.style.display==='block','filtros incompatíveis não mostram falso positivo');
sandbox.window._filterBarState.chaves.gender='all'; F();
ok(vis()[1]===true && vis()[0]===false,'categoria Power sem gênero restringe somente o jogo Power');
sandbox.window._filterBarState.chaves.skill='all'; F();
ok(vis().every(Boolean),'limpar gênero/categoria restaura os jogos');

// O novo filtro compõe com busca e "Só meus jogos"; não aceita cards sem jogo.
cards[0].getAttribute=(k)=>({'data-players':'José Silva | Ana','data-match-num':'167','data-my-match':'1','data-bracket-pending-match':'1'})[k];
cards[1].getAttribute=(k)=>({'data-players':'Bruno / Carla | Bruno | Carla','data-match-num':'168','data-my-match':'0','data-bracket-pending-match':'0'})[k];
cards[2].getAttribute=(k)=>({'data-players':'Dinho 168 | Elza','data-match-num':'169','data-my-match':'0','data-bracket-pending-match':'1'})[k];
sandbox.window._showOnlyPendingMatches=true; F();
ok(JSON.stringify(vis())==='[true,false,true]','pendentes escondem apenas jogo definitivo/indefinido');
sandbox.window._showOnlyMyMatches=true; F();
ok(JSON.stringify(vis())==='[true,false,false]','pendentes + meus jogos: interseção');
input.value='dinho'; F();
ok(vis().every(v=>!v),'busca + pendentes + meus jogos preservam interseção');
input.value=''; sandbox.window._showOnlyMyMatches=false; sandbox.window._showOnlyPendingMatches=false; F();

// Também para uma vaga, apenas os jogos cujo texto corresponde ficam visíveis.
const ghostCard=mkEl({'data-players':'Jogador X | Ana'},colA);
cards.push(ghostCard);
input.value='jogador'; F();
ok(vis()[0]===false && vis()[1]===false && vis()[3]===true,
  'buscar Jogador X mostra apenas o jogo que contém a vaga');
ok(vis()[2]===false,'buscar Jogador X não mostra grupo sem Jogador X');
input.value=''; F();
ok(vis().every(Boolean),'limpar a busca do Jogador X restaura os jogos');

// Código de grupo é uma identidade da série, não texto de atleta ou jogo.
// A consulta B2 deve incluir os três confrontos do quarteto e ocultar B1.
const groupB1=mkEl({'data-group-box':'1','data-monarch-group':'1','data-group-code':'B1'});
colB.parentElement=groupB1; groupB1.children.push(colB);
groupBox.getAttribute=(k)=>({'data-group-box':'1','data-monarch-group':'1','data-group-code':'B2'})[k];
const oldGet=sandbox.document.getElementById;
sandbox.document.getElementById=(id)=>id==='view-container'
  ? {querySelector:(sel)=>sel==='[data-group-code="B2"]'?groupBox:sel==='[data-group-code="B1"]'?groupB1:null}
  : oldGet(id);
input.value='b2'; F();
ok(JSON.stringify(vis())==='[true,true,false,true]' && groupBox.style.display!=='none' && groupB1.style.display==='none',
  'buscar B2 mostra o grupo inteiro e esconde B1');
input.value='b1'; F();
ok(JSON.stringify(vis())==='[false,false,true,false]' && groupB1.style.display!=='none',
  'buscar B1 mostra somente o próprio grupo');


// ── A barra tem que existir TAMBÉM no bracket INLINE — e FORA do container dele ──
// Bug 1 (v1.4.14→18): gateei a injeção com `!isInline`, copiando o gate que existe pros
// BOTÕES DE AÇÃO (esses sim seriam duplicados na página do torneio). Resultado: a barra não
// aparecia em #tournaments/<id> — exatamente a tela onde o dono foi procurar alguém.
// Bug 2 (v1.7.10): a barra existia no inline, mas nascia DENTRO do #inline-bracket-container.
// `position:sticky` só gruda enquanto O PAI está na viewport, então ela DESCOLAVA do cabeçalho
// antes do fim da página (medido a 390px: topo em -187px, ~358px antes do fim).
// ASSERÇÃO REVISADA (o invariante NÃO mudou — "a busca existe na tela inline" continua
// travado): o que mudou foi QUEM emite. Agora quem emite no inline é o renderTournaments,
// logo acima do #inline-bracket-container — mesma posição visual, pai que dura a página toda.
// Por isso o gate `isInline` em bracket.js voltou a ser CORRETO ali: sem ele, DUAS barras.
(function () {
  const fs2 = require('fs'), path2 = require('path');
  const brSrc = fs2.readFileSync(path2.join(__dirname, '..', 'js', 'views', 'bracket.js'), 'utf8');
  const tSrc  = fs2.readFileSync(path2.join(__dirname, '..', 'js', 'views', 'tournaments.js'), 'utf8');

  const m = brSrc.match(/if \(([^)]*)typeof window\._bracketBar === 'function'\) \{/);
  ok(!!m, 'injeção do _bracketBar não encontrada em bracket.js');
  const brGateiaInline = !!(m && m[1].indexOf('isInline') !== -1);

  // O invariante REAL: a tela inline (#tournaments/<id>) emite a barra em ALGUM lugar.
  const tEmite = /window\._bracketBar\s*===\s*'function'\s*\?\s*window\._bracketBar\(visible\[0\],\s*true\)/.test(tSrc)
              || /window\._bracketBar\(visible\[0\],\s*true\)/.test(tSrc);
  ok(brGateiaInline ? tEmite : true,
    'REGRESSÃO: bracket.js gateia por isInline e o renderTournaments NÃO emite a barra — a busca some do chaveamento inline');
  ok(!brGateiaInline ? !tEmite : true,
    'REGRESSÃO: barra DUPLICADA no inline (bracket.js não gateia e tournaments.js também emite)');
  ok(tEmite || !brGateiaInline, 'a busca precisa existir na tela inline por um dos dois caminhos');

  // ⚠️ ASSERÇÃO REVISADA em 05/ago/2026 (v1.7.43). Ela exigia que a barra ficasse
  // IMEDIATAMENTE acima do #inline-bracket-container — a posição que a 1.7.14 escolheu.
  // MEDIDO no navegador do dono: ali a barra cai em y=2826, porque há 2.320px de detalhe do
  // torneio ANTES dela — e `sticky` NÃO puxa nada pra cima, só prende depois que a rolagem
  // leva a posição natural acima do `top`. Era preciso rolar ~2.700px pra ela grudar, e o
  // "trava quando entra e depois quebra" era o conteúdo acima terminando de montar.
  // Ordem do dono: "travado no topo sempre visível e ativo" → 1ª irmã depois do CABEÇALHO.
  //
  // O que a asserção protegia de verdade — a barra NÃO pode nascer dentro do container do
  // chaveamento, senão o `sticky` morre junto com o pai (o defeito que a 1.7.14 consertou) —
  // continua travado abaixo, e agora com o pai correto sendo o #view-container.
  if (tEmite) {
    const bloco = tSrc.slice(tSrc.indexOf('window._bracketBar(visible[0], true)'),
                             tSrc.indexOf('window._bracketBar(visible[0], true)') + 260);
    ok(/\$\{filterBarHtml\}/.test(bloco) || /id="inline-bracket-container"/.test(bloco),
      'a barra do inline fica no TOPO do fluxo (logo após o cabeçalho), não no meio da página');
    const antesDaBarra = tSrc.slice(0, tSrc.indexOf('window._bracketBar(visible[0], true)'));
    ok(!/id="inline-bracket-container"[\s\S]*$/.test(antesDaBarra.slice(-400)),
      'a barra NUNCA nasce DENTRO/depois do #inline-bracket-container (sticky morre com o pai)');
  }
})();

// Só a digitação escolhe outra aba: snapshots e busca programática preservam
// a aba ativa. O mesmo caminho usa dia em torneios com abas por data.
let selectedTabs=[];
let dateTabs='0';
const searchTabRoot={getAttribute:(key)=>({
  'data-tournament-id':'tour_search', 'data-bracket-date-tabs':dateTabs,
  'data-bracket-round-tabs':'1'
})[key]};
const originalQueryAll=sandbox.document.querySelectorAll;
sandbox.document.querySelectorAll=(selector)=>selector==='[data-bracket-tabs-root]'?[searchTabRoot]:originalQueryAll(selector);
sandbox.window._currentBracketTournament={id:'tour_search',participants:[]};
sandbox.window._filterBarState={chaves:{gender:'all',skill:'all'}};
sandbox.window._bracketTabState={tour_search:{gender:'masc',category:'Masc Power',round:'2'}};
sandbox._bracketTabsApply=(tid,gender,category,round)=>{
  selectedTabs.push([tid,gender,category,round]);
  sandbox.window._bracketTabState[tid]={gender,category,round};
  cards.forEach(card=>{ card.hidden=card.getAttribute('data-bracket-tab-category')!==category; });
};
cards[0].getAttribute=(key)=>({
  'data-players':'José Silva | Ana','data-match-num':'167',
  'data-bracket-tab-gender':'fem','data-bracket-tab-day':'22/10',
  'data-bracket-tab-category':'Fem Light','data-bracket-tab-round':'1'
})[key];
cards[1].getAttribute=(key)=>({
  'data-players':'Bruno | Carla','data-match-num':'168',
  'data-bracket-tab-gender':'masc','data-bracket-tab-day':'23/10',
  'data-bracket-tab-category':'Masc Power','data-bracket-tab-round':'2'
})[key];
cards[2].getAttribute=(key)=>({ 'data-players':'Outro jogo','data-match-num':'169' })[key];
ghostCard.getAttribute=(key)=>({ 'data-players':'Outro grupo' })[key];
cards[0].hidden=true; cards[1].hidden=false;
input.value='jose'; F();
ok(selectedTabs.length===0,'refiltro automático não troca aba com busca preenchida');
F('input');
ok(JSON.stringify(selectedTabs)==='[["tour_search","fem","Fem Light","1"]]',
  'digitação abre a categoria e rodada do primeiro jogo correspondente');
ok(cards[0].hidden===false && empty.style.display==='none','jogo encontrado fica visível sem aviso vazio');
selectedTabs=[]; cards[0].hidden=true; cards[1].hidden=false;
sandbox.window._bracketTabState.tour_search={gender:'23/10',category:'Masc Power',round:'2'};
dateTabs='1'; input.value='jose'; F('input');
ok(JSON.stringify(selectedTabs)==='[["tour_search","22/10","Fem Light","1"]]',
  'aba de data usa o dia do jogo, não o gênero');
selectedTabs=[]; input.value='jose'; F('input');
ok(selectedTabs.length===0,'resultado já visível não altera a aba');
const previousSecondSearchCard=cards[1].getAttribute;
cards[0].getAttribute=(key)=>({
  'data-players':'José Silva','data-match-num':'167','data-bracket-scheduled-at':'3000',
  'data-bracket-tab-gender':'fem','data-bracket-tab-day':'22/10',
  'data-bracket-tab-category':'Fem Light','data-bracket-tab-round':'1'
})[key];
cards[1].getAttribute=(key)=>({
  'data-players':'José Silva','data-match-num':'168','data-bracket-scheduled-at':'1000',
  'data-bracket-tab-gender':'masc','data-bracket-tab-day':'23/10',
  'data-bracket-tab-category':'Masc Power','data-bracket-tab-round':'2'
})[key];
dateTabs='0'; selectedTabs=[]; cards[0].hidden=false; cards[1].hidden=true;
sandbox.window._bracketTabState.tour_search={gender:'fem',category:'Fem Light',round:'1'};
F('input');
ok(JSON.stringify(selectedTabs)==='[["tour_search","masc","Masc Power","2"]]',
  'com dois jogos da mesma pessoa, a busca abre a aba do primeiro horário, não a primeira no DOM');
cards[1].getAttribute=previousSecondSearchCard;
selectedTabs=[];
input.value='ninguém'; F('input');
ok(selectedTabs.length===0,'busca sem resultado não troca a aba');
let hydratedName='';
sandbox.window._nameForUid=()=>hydratedName;
sandbox.window._userProfileCache={};
cards[0]._spUids=null;
cards[0].getAttribute=(key)=>({
  'data-players':'','data-player-uids':'uid-pending','data-match-num':'167',
  'data-bracket-tab-gender':'fem','data-bracket-tab-day':'22/10',
  'data-bracket-tab-category':'Fem Light','data-bracket-tab-round':'1'
})[key];
cards[0].hidden=true; cards[1].hidden=false;
selectedTabs=[]; input.value='jose'; F('input');
ok(selectedTabs.length===0,'nome ainda aguardando hidratação não seleciona aba por falso acerto');
hydratedName='José Silva'; F();
ok(selectedTabs.length===0,'hidratação posterior não troca aba sem nova digitação');
const storeSource=fs.readFileSync(path.join(ROOT,'js','store.js'),'utf8');
const searchInputStart=storeSource.indexOf('window._fbSearchInput = function');
const searchInputEnd=storeSource.indexOf('// ✕ do campo de busca:',searchInputStart);
const inputOrigins=[];
const barSandbox={window:null,document:{getElementById:()=>({style:{}})},console};
barSandbox.window=barSandbox;
barSandbox.window._filterBarCfg={chaves:{searchId:'bracket-search',onSearchInput:'window._bracketApplyFilter("input")'}};
barSandbox.window._fbAction=()=>inputOrigins.push('normal');
barSandbox.window._bracketApplyFilter=(origin)=>inputOrigins.push(origin);
vm.createContext(barSandbox);
vm.runInContext(storeSource.slice(searchInputStart,searchInputEnd),barSandbox,{filename:'filter-search-input'});
barSandbox.window._fbSearchInput('chaves',{value:'jose'},'input');
ok(JSON.stringify(inputOrigins)==='["normal","input"]','digitação executa filtro normal e depois seleção de aba');
inputOrigins.length=0;
barSandbox.window._fbSearchInput('chaves',{value:'jose'});
ok(JSON.stringify(inputOrigins)==='["normal"]','atalho programático de sobrenome não seleciona outra aba');
ok(/_fbSearchInput\(\\'\s*' \+ key \+ '\\',this,\\'input\\'\)/.test(storeSource),
  'input da barra passa origem explícita');

console.log((fail===0?'✅':'❌')+` bracket-search: ${pass} ok, ${fail} falharam`);
process.exit(fail===0?0:1);
