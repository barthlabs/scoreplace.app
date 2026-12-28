'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('@playwright/test');
const source = fs.readFileSync('js/views/bracket.js', 'utf8');
assert.match(source, /blockButton\.textContent = 'Bloco'/,
  'ação em bloco é um botão independente de uma palavra');
assert.match(source, /button\.textContent = 'Encerra'/,
  'ação individual é um botão independente de uma palavra');
assert.match(source, /action: 'release', monarchEndWholeBlock:blockMode, operationId: _courtOperationId\(\)/,
  'ambos os botões enviam explicitamente a intenção de encerramento');
assert.doesNotMatch(source, /sp-operations-series-switch/,
  'a operação usa botões, sem controle toggle');
assert.match(source, /sp-monarch-group-title-row/);
assert.match(source, /sp-monarch-group-controls/);
assert.match(source, /pending = matches\.filter\(function \(m\) \{ return m && released\[String\(m\.id\)\] && !occupancy\.isFinished\(m\); \}\)/,
  'jogo liberado não é removido dos pendentes por haver sucessor em quadra');
assert.doesNotMatch(source, /existing\._spSeriesModeBusy/,
  'não existe bloqueio global para mudanças entre séries');
const tieCardStart = source.indexOf('<div class="sp-operations-pending-tie-card">');
const tieChoicesStart = source.indexOf('<div class="sp-operations-pending-tie-choices">', tieCardStart);
const tieCardEnd = source.indexOf("'</div></article>'", tieChoicesStart);
assert(tieCardStart > 0 && tieChoicesStart > tieCardStart && tieCardEnd > tieChoicesStart,
  'as opções de quem avança ficam dentro da caixa amarela do desempate');
const sourceStart = source.indexOf('window._directBracketSlotSource = function');
const sourceEnd = source.indexOf('// Competições por times', sourceStart);
assert(sourceStart > 0 && sourceEnd > sourceStart);
const groupLabels = { _collectAllMatches: () => [], _safeHtml: value => String(value) };
new Function('window', source.slice(sourceStart, sourceEnd))(groupLabels);
assert.equal(groupLabels._directBracketSlotLabel({}, { id:'silver-135', p2:'TBD', p2GroupSource:6 }, 'p2'),
  'Vencedor do Grupo 6', 'vaga da Prata preserva a origem sem simular uma dupla definida');
assert.equal(groupLabels._directBracketSlotLinkHtml({ id:'camis' }, { id:'silver-135', p2GroupSource:6 }, 'p2'), '',
  'vaga de grupo ainda não definido não cria link falso para jogo eliminatório');
const stageStart = source.indexOf('function _bracketOperationsStage(');
const stageEnd = source.indexOf('function _bracketOperationsReplica(', stageStart);
assert(stageStart > 0 && stageEnd > stageStart);
const operationStage = new Function(source.slice(stageStart, stageEnd) + '\nreturn _bracketOperationsStage;')();
const diamondRounds = [1, 2, 3].map(round => ({ category:'Fem Diamante', phaseIndex:1, bracket:'main', round }));
assert.equal(operationStage(diamondRounds[0], { phases:[{ kind:'classification' }, { kind:'elimination' }] }, diamondRounds), 'Quartas de final');
assert.equal(operationStage(diamondRounds[1], { phases:[{ kind:'classification' }, { kind:'elimination' }] }, diamondRounds), 'Semifinal');
const goldRounds = [1, 2, 3, 4].map(round => ({ category:'Fem Ouro', phaseIndex:1, bracket:'main', round }));
assert.equal(operationStage(goldRounds[0], { phases:[{ kind:'classification' }, { kind:'elimination' }] }, goldRounds),
  'Oitavas de final', 'jogo 85 da Ouro identifica a etapa no placar pendente');
assert.equal(operationStage({ ...diamondRounds[0], isMonarch:true, phaseIndex:0 }, { phases:[{ kind:'classification' }] }, diamondRounds), 'Classificatória');
assert.equal(operationStage({ isTieBreak:true }, {}, []), 'Desempate');
const futureStart = source.indexOf('function _bracketOperationsFutureEstimates(');
const operationStageLabel = new Function(source.slice(stageStart, futureStart) + '\nreturn _bracketOperationsStageLabel;')();
assert.equal(operationStageLabel({ isMonarch:true, scheduledGroupLabel:'B1', groupName:'R1 Grupo F' },
  {phases:[{kind:'classification'}]},[]),'Classificatória');
assert.equal(operationStageLabel({ isMonarch:true, groupName:'R1 Grupo F' }, { phases:[{ kind:'classification' }] }, []),
  'Classificatória', 'cabeçalho mantém apenas a fase');
assert.equal(operationStageLabel({ isMonarch:true, monarchGroup:5, category:'Fem Prata' },
  { phases:[{ kind:'classification' }] }, [{ monarchGroup:5, category:'Fem Prata', groupName:'R1 Grupo F' }]),
  'Classificatória', 'grupo sai do cabeçalho da série');
const operationGroupLabel = new Function(source.slice(stageStart, futureStart) + '\nreturn _bracketOperationsDisplayGroup;')();
assert.equal(operationGroupLabel({ isMonarch:true, groupName:'R1 Grupo F' }, {}, []), 'Grupo F');
assert.equal(operationGroupLabel({ scheduledGroupLabel:'A' }, {}, []), 'Grupo A');
assert.equal(operationGroupLabel({ isMonarch:true, category:'Fem A', monarchGroup:0,
  officialGroupLabel:'Grupo 1', scheduledGroupLabel:'A' },
  { officialGroupNamesByCategory:{ 'Fem A':['Grupo 2'] } }, []), 'Grupo 1');
assert.equal(operationGroupLabel({ isMonarch:true, category:'Fem A', monarchGroup:0,
  scheduledGroupLabel:'A' },
  { officialGroupNamesByCategory:{ 'Fem A':['Grupo 1'] } }, []), 'Grupo 1');
assert.equal(operationGroupLabel({ isMonarch:true, category:'Fem A', scheduledGroupLabel:'B' },
  { officialGroupNamesByCategory:{ 'Fem A':['Grupo 1'] } }, []), 'Grupo B',
  'sem índice de grupo não usa o nome oficial do primeiro grupo');
assert.equal(operationGroupLabel({ isMonarch:true, scheduledGroupLabel:'', monarchGroup:0 }, {}, [],
  { matches:[{ scheduledGroupLabel:'1' }] }), 'Grupo 1');
assert.equal(operationGroupLabel({ isMonarch:true, officialGroupLabel:'G1', scheduledGroupLabel:'A' }, {}, []), 'G1');
assert.equal(operationGroupLabel({ isMonarch:true, scheduledGroupLabel:'G1' }, {}, []), 'Grupo G1');
const quartetConfig={phases:[{classification:{structure:'groups',partnerRotation:'groups'}}]};
assert.equal(operationGroupLabel({isMonarch:true,phaseIndex:0,monarchGroup:2,scheduledGroupLabel:'C2',groupName:'R1 Grupo C'},quartetConfig,[]),
  'Grupo 3','quarteto usa número da categoria antes do código técnico');
assert.equal(operationGroupLabel({isMonarch:true,phaseIndex:0,monarchGroup:2,scheduledGroupLabel:'',groupName:''},quartetConfig,[]),
  'Grupo 3','índice ainda fornece o nome quando não há rótulo');
assert.equal(operationGroupLabel({isMonarch:true,phaseIndex:0,monarchGroup:0,groupName:'R1 Grupo 3'},quartetConfig,[]),
  'Grupo 3','nome numérico salvo vence o índice');
assert.equal(operationGroupLabel({isMonarch:true,phaseIndex:0,monarchGroup:2,scheduledGroupLabel:'C2',groupName:'Grupo C'},
  {...quartetConfig,superEight:true},[]),'Grupo C2','Super 8 preserva o rótulo próprio');
const navStart = source.indexOf('function _bracketOperationsNavHtml(');
const navEnd = source.indexOf('function _bracketOperationsStandingsHtml(', navStart);
const operationsNav = new Function('window', source.slice(navStart, navEnd) +
  '\nreturn _bracketOperationsNavHtml;')({ _safeHtml:value => String(value) });
const officialNav = operationsNav({ key:'id-1|id-2|id-3', name:'R1 Grupo A',
  matches:[{ _gameNum:1 }, { _gameNum:7 }, { _gameNum:13 }] }, 3, 'next:1', 'Grupo 1');
assert.match(officialNav, /sp-operations-nav-title">Grupo 1</);
assert.match(officialNav, /Jogo anterior do Grupo 1/);
assert.match(officialNav, /data-operations-group="id-1\|id-2\|id-3"/);
const categoryHtml = new Function('window', source.slice(source.indexOf('window._bracketOperationalCategoryHtml = function'), stageStart) +
  '\nreturn window._bracketOperationalCategoryHtml;')({ _safeHtml: value => String(value) });
assert.equal(categoryHtml('', 'Fem C · Grupo A', 'Fem C'),
  '<strong class="sp-operations-group-label">Fem C · Grupo A</strong>',
  'categoria que já está no rótulo do grupo não aparece duas vezes');
const futureEnd = source.indexOf('function _bracketOperationsReplica(', futureStart);
assert(futureStart > 0 && futureEnd > futureStart);
const futureEstimates = new Function('window', source.slice(futureStart, futureEnd) +
  '\nreturn _bracketOperationsFutureEstimates;')({ ScoreplaceMatchTiming: { config: () => ({ game: 40 }) } });
const futureMatches = [
  { id:'semi-93', _gameNum:93, category:'Fem Ouro', phaseIndex:1, round:3, roundName:'Semifinal', officialGroupBracket:true,
    p1:'Almeida / Pieri', p2:'Gava / Batochio' },
  { id:'semi-94', _gameNum:94, category:'Fem Ouro', phaseIndex:1, round:3, roundName:'Semifinal', officialGroupBracket:true,
    p1:'TBD', p2:'TBD' },
  { id:'final-95', _gameNum:95, category:'Fem Ouro', phaseIndex:1, round:4, roundName:'Final', officialGroupBracket:true,
    p1:'TBD', p2:'TBD' },
  { id:'prata', _gameNum:104, category:'Fem Prata', phaseIndex:0, isMonarch:true, p1:'Ana', p2:'Bia' }
];
const estimated = futureEstimates({ future:futureMatches, courts:['Quadra 1'], active:[] }, {});
assert(estimated.get('semi-94') > estimated.get('semi-93'), 'estimativas acompanham a ordem da fila');
const plannedStart = source.indexOf('function _bracketOperationsPlannedPreview(');
const plannedEnd = source.indexOf('function _matchAllCourtsOccupiedLabel(', plannedStart);
assert(plannedStart > 0 && plannedEnd > plannedStart);
const plannedWindow = {
  _safeHtml: value => String(value),
  _tournamentGamesPlan: () => ({ totalPlanned: 12 }),
  renderMatchCard: (match, _canEnter, _tid, number, _compact, _pending, options) => {
    assert.equal(options.planned, true);
    assert.equal(options.readOnly, true);
    assert.equal(match.scheduledGameNumber, undefined);
    return '<article class="sp-match-card sp-match-card--planned"><div class="sp-mc-head">JOGO ' + number +
      '<button disabled>Aplicar W.O.</button><button disabled>Ao Vivo</button></div>' +
      '<div class="sp-mc-team-row">' + match.p1 + '</div><div class="sp-mc-team-row">' + match.p2 + '</div>' +
      '<div class="sp-match-operational"><select disabled></select><button disabled>OK</button></div></article>';
  },
  _sumulaUpcomingBracket: () => ({ source:'geometry', categories:['Categoria B','Categoria C'].map(category => ({
    category, matches:[1,2,3].map((number) => ({ id:category + number, round:number === 3 ? 2 : 1, bracket:'main',
      nextMatchId:number<3?category+'3':undefined, nextSlot:number===1?'p1':'p2',
      source1:number===1?'C':number===2?'D':'',source2:number===1?'F':number===2?'E':'',
      source1Ranks:number<3?[1,2]:[],source2Ranks:number<3?[1,2]:[] }))
  })) })
};
const plannedHelpers = new Function('window', source.slice(stageStart, futureStart) + source.slice(plannedStart, plannedEnd) +
  '\nreturn {preview:_bracketOperationsPlannedPreview, html:_bracketOperationsPlannedHtml};')(plannedWindow);
const plannedTournament = { currentPhaseIndex:0, phases:[{kind:'classification'},{kind:'elimination'}] };
assert.equal(plannedHelpers.preview(plannedTournament, []).length, 6,
  'duas semifinais e uma final por categoria entram na linha de controle antes da materialização');
const plannedHtml = plannedHelpers.html(plannedTournament, []);
assert.equal((plannedHtml.match(/<small class="sp-operations-stage">Semifinal/g) || []).length, 4);
assert.equal((plannedHtml.match(/<small class="sp-operations-stage">Final/g) || []).length, 2);
assert.match(plannedHtml,/1º e 2º do Grupo C[\s\S]*1º e 2º do Grupo F/,
  'a operação mostra os grupos de origem de cada confronto antes da classificação');
assert.match(plannedHtml,/Vencedor da semifinal 1[\s\S]*Vencedor da semifinal 2/,
  'a final permanece na linha de controle com suas duas origens');
assert.match(plannedHtml,/PRÓXIMO JOGO · 1\/12[\s\S]*PRÓXIMO JOGO · 6\/12/,
  'a prévia recebe numeração estável e o total do plano');
assert.equal((plannedHtml.match(/<button disabled/g) || []).length, 18,
  'os controles do card previsto aparecem desabilitados');
assert.doesNotMatch(plannedHtml, /data-operations-match=/,
  'jogo planejado não é reconhecido como uma partida materializada');
assert.equal(plannedHelpers.preview(plannedTournament, [{phaseIndex:1,category:'Categoria B'}]).length, 3,
  'categoria materializada usa seus jogos reais, sem duplicar a projeção');
assert.equal(plannedHelpers.preview(plannedTournament, [
  {phaseIndex:1,category:'Categoria B'}, {phaseIndex:1,category:'Categoria C'}
]).length, 0);
plannedWindow._sumulaUpcomingBracket = () => ({ pending:'sem plano', categories:[] });
assert.equal(plannedHelpers.preview(plannedTournament, []).length, 0,
  'plano indisponível não inventa confrontos');

const start = source.indexOf('function _bracketTabCategoryMatches(');
const end = source.indexOf('function _bracketAgendaExpected(', start);
assert(start > 0 && end > start);
const dateStart = source.indexOf('function _matchCardDateTime(ms, t)');
const dateEnd = source.indexOf('\n// Evento concentrado', dateStart);
assert(dateStart > 0 && dateEnd > dateStart);
const visibleDateTime = new Function('_matchCardTimeZone', source.slice(dateStart, dateEnd) +
  '\nreturn _matchCardVisibleDateTime;')(() => 'America/Sao_Paulo');
const at = Date.parse('2026-11-13T11:00:00Z');
assert.equal(visibleDateTime(at, { scheduleWindow: { days: [{ day: '2026-11-13' }] } }, true), '08:00');
assert.equal(visibleDateTime(at, { scheduleWindow: { days: [{ day: '2026-11-13' }, { day: '2026-11-14' }] } }, true), '13/11 08:00');
assert.equal(visibleDateTime(at, { scheduleWindow: { days: [{ day: '2026-11-13' }] } }, false), '13/11 08:00');
const daySource = source.slice(source.indexOf('window._bracketMatchCallDayStatus = function'),
  source.indexOf('\n// Evento concentrado é uma decisão', source.indexOf('window._bracketMatchCallDayStatus = function')));
const dayWindow = { ScoreplaceMatchDay:require('../js/domain/match-day.js') };
new Function('window', daySource)(dayWindow);
const testDayTournament = {testModeEnabled:true,scheduleWindow:{days:[{day:'2026-12-19'},{day:'2026-12-20'}]}};
const laterGame = {scheduledAt:'2026-12-20T12:00:00-03:00'};
assert.deepEqual(dayWindow._bracketMatchCallDayStatus(testDayTournament,laterGame,Date.parse('2026-12-12T20:00:00Z')),
  {currentDay:'2026-12-19',matchDay:'2026-12-20',simulated:true,otherDay:true,future:true},
  'teste compara o segundo dia com o primeiro, sem transformar a data real em data de gravação');
assert.equal(dayWindow._bracketMatchCallDayStatus({...testDayTournament,testModeEnabled:false},laterGame,
  Date.parse('2026-12-21T20:00:00Z')).future,false,'fora do teste, a referência é o dia real');
const callStart = source.indexOf('window._confirmMatchCourtCall = function');
const callEnd = source.indexOf('\nwindow._adjustMatchCourtClock = function',callStart);
const callWindow = {_findTournamentById:()=>({...testDayTournament,matches:[{id:'later',...laterGame}]}),
  _collectAllMatches:t=>t.matches,_bracketMatchCallDayStatus:dayWindow._bracketMatchCallDayStatus,
  _callCF:()=>{throw Error('cancelamento não pode chamar o servidor');}};
let confirmText='';
let confirmFutureCall=null;
let serverFutureCall=null;
new Function('window','_matchCourtKey','_matchCourtEdits','_confirmCourtOperation','_beginCourtOperation',
  source.slice(callStart,callEnd))(callWindow,(_t,id)=>id,new Map(),
  (_t,_id,_action,title,message,confirm)=>{confirmText=message;confirmText=''+title+' — '+confirmText;confirmFutureCall=confirm;return Promise.resolve(null);},
  ()=>({accept:()=>true,finish:()=>{}}));
callWindow._confirmMatchCourtCall({closest:()=>({querySelector:()=>({value:'Quadra 1'})})},'sb_test','later');
assert.match(confirmText,/Jogo previsto para amanhã.*amanhã.*Tem certeza que quer pôr em quadra agora.*horário real de agora/,
  'jogo previsto para amanhã pede apenas confirmação, sem bloquear a chamada');

(async () => {
  callWindow._findTournamentById=()=>({...testDayTournament,matches:[{id:'later',...laterGame}]});
  callWindow._callCF=(_name,payload)=>{serverFutureCall=payload;return Promise.resolve({data:{ok:true,courtCalledAt:'2026-12-19T10:00:00.000Z'}});};
  callWindow._bracketCourtReleased=()=>({});
  const callButton={disabled:false,textContent:'OK',closest:()=>({querySelector:()=>({value:'Quadra 1'})})};
  const originalButton=callWindow._confirmMatchCourtCall;
  const callFunction=source.slice(callStart,callEnd);
  new Function('window','_matchCourtKey','_matchCourtEdits','_confirmCourtOperation','_beginCourtOperation','_syncMatchCourtCopies','_matchConflictOutsideCourt',callFunction)(
    callWindow,(_t,id)=>id,new Map(),
    (_t,_id,_action,_title,_message,confirm)=>{confirmFutureCall=confirm;return Promise.resolve(null);},
    ()=>({accept:()=>true,finish:()=>{}}),()=>{},()=>false);
  await confirmFutureCall();
  assert.equal(serverFutureCall.confirmCall,true,'confirmar aviso permite chamar o jogo previsto para amanhã');
  assert.equal(serverFutureCall.court,'Quadra 1');
  callWindow._confirmMatchCourtCall=originalButton;
  const browser = await chromium.launch({ ignoreDefaultArgs:['--hide-scrollbars'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<main id="view-container"><section id="tourn-grid-container"></section><nav data-bracket-tabs-root="1" data-tournament-id="sb_test"></nav><section id="rounds"><article id="card-m2" class="sp-match-card"></article></section></main>');
    await page.addStyleTag({ path: 'css/components.css' });
    await page.addStyleTag({ path: 'css/bracket.css' });
    await page.addScriptTag({ path: 'js/domain/next-match.js' });
    await page.addScriptTag({ path: 'js/domain/court-occupancy.js' });
    await page.addScriptTag({ path: 'js/domain/group-alternation.js' });
    await page.addScriptTag({ path: 'js/views/bracket-model.js' });
    await page.addScriptTag({ content: source.slice(start, end) });
    await page.addScriptTag({ content: source.slice(source.indexOf('function _limparCamadasTransitóriasDaChave('), source.indexOf('function _pintarEmEtapas(')) });
    await page.addScriptTag({ content: source.slice(source.indexOf('function _bracketToggleEmptySourceRounds('), source.indexOf('function _bracketGeneralRefreshStandings(')) });
    const state = await page.evaluate(async () => {
      window._matchCardTimestamp = value => value ? Date.parse(value) : 0;
      window._bracketSyncRoundHeadingOffsets = () => {};
      window._isConcentratedTournament = () => true;
      window._safeHtml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
      window.AppStore = { currentUser: { uid: 'org' } };
      window._isUserAuthority = (t, u) => ['org', 'ref'].includes(u.uid);
      window._isUserOrgOrCoHost = (t, u) => !!u && u.uid === t.creatorUid;
      window._souOrganizador = () => window.AppStore.currentUser.uid === 'org';
      window._resultEntryIncludes = () => true;
      window.renderMatchCard = (m, canEnter, tid, num, compact, pending, opts) => opts && opts.planned
        ? '<article class="sp-match-card sp-match-card--planned"><div class="sp-mc-head">JOGO ' + num +
          '<span class="sp-mc-acts"><button disabled>Aplicar W.O.</button><button disabled>Ao Vivo</button></span></div>' +
          '<div class="sp-mc-team-row">' + m.p1 + '</div><div class="sp-mc-team-row">' + m.p2 + '</div>' +
          '<div class="sp-match-operational"><select disabled></select><button disabled>OK</button></div></article>'
        : _bracketScopeReplicaHtml(
        '<article class="sp-match-card" id="card-' + m.id + '"><div class="sp-mc-head">JOGO ' + num +
        (m.courtCalledAt ? '<div class="sp-mc-acts"><button class="cancel-x-btn" onclick="window._cancelCourtAction()">Cancelar</button>' +
        '<button class="sp-match-end-court" onclick="window._endMatchOnCourt()">Encerra</button></div>' : '') +
        '<button id="live-' + m.id + '" onclick="window._openLiveScoringForMatch()">📡 Ao Vivo</button>' +
        '<button class="wo-action" onclick="window._woOpenClaim()">Aplicar W.O.</button>' +
        '<button class="open-action" onclick="window._editResultInline()">Editar</button>' +
        '<button id="confirm-' + m.id + '" data-confirm-for="' + m.id + '" style="display:none" onclick="window._irrelevant()">✓ Confirmar</button></div>' +
        '<div class="team"><strong>TIME A</strong><span>' + m.p1 + '</span><label for="s1-' + m.id + '">Placar</label><input id="s1-' + m.id + '" oninput="window._irrelevant()"></div>' +
        '<div class="versus">VS</div><div class="team"><strong>TIME B</strong><span>' + m.p2 + '</span><input id="s2-' + m.id + '" oninput="window._irrelevant()"></div>' +
        '<div class="sp-match-operational" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><label class="sp-match-court"><select onclick="event.stopPropagation()" data-persisted-court="' + m.court + '"><option>' + m.court + '</option></select></label>' +
        '<button class="sp-match-confirm">OK</button>' + (m.courtCalledAt ? '<span class="sp-match-court-clock" style="margin-left:auto"><button class="sp-match-clock-action sp-match-clock-next">FF</button><span class="sp-match-clock-label">Chamado</span><span class="sp-match-clock-next-slot"></span><span class="sp-match-call-timer">00:01</span></span>' : '') +
        '</div></article>', opts.idScope);
      const t = { id: 'sb_test', creatorUid: 'org', testModeEnabled: true, _nJogos: 2, courtNames: ['Quadra 4', 'Quadra 5'], matches: [
        { id: 'm1', _gameNum: 1, p1: 'A / B', p2: 'C / D', scheduledAt: '2026-10-22T18:00:00Z', court: 'Quadra 5' },
        { id: 'm2', _gameNum: 2, p1: 'E / F', p2: 'G / H', scheduledAt: '2026-10-22T18:35:00Z', court: 'Quadra 4' }
      ] };
      window._tournamentGamesPlan = () => ({ totalPlanned: 90 });
      window._findTournamentById = () => t;
      window._openLiveScoringForMatch = (tid, mid) => { window.live = [tid, mid]; };
      window._woOpenClaim = (tid, key) => { window.wo = [tid, key]; };
      window._bracketOperationsOpen = (tid, mid) => { window.opened = [tid, mid]; };
      window._saveResultInline = (tid, mid, card) => { window.saved = [tid, mid, ...[...card.querySelectorAll('input[data-operations-source-input]')].map(input => input.value)]; };
      window._confirmMatchCourtCall = (button, tid, mid) => {
        window.called = [tid, mid, button.closest('.sp-match-operational').querySelector('select').value];
        t.matches.find(m => m.id === mid).courtCalledAt = '2026-10-22T18:01:00Z';
        window._bracketOperationsRefresh(t, root);
      };
      window._adjustMatchCourtClock = (button, tid, mid, action) => { window.clock = [tid, mid, action]; };
      let root = document.querySelector('[data-bracket-tabs-root]');
      const detail = document.getElementById('view-container');
      const rounds = document.getElementById('rounds');
      const resizeListeners = new Set();
      const oldRows = [];
      const oldObservers = new Set();
      const NativeObserver = window.ResizeObserver;
      window.ResizeObserver = class extends NativeObserver {
        observe(target) { super.observe(target); oldObservers.add(this); }
        disconnect() { super.disconnect(); oldObservers.delete(this); }
      };
      const addListener = window.addEventListener;
      const removeListener = window.removeEventListener;
      window.addEventListener = function(type, fn, ...args) {
        if (type === 'resize') resizeListeners.add(fn);
        return addListener.call(this, type, fn, ...args);
      };
      window.removeEventListener = function(type, fn, ...args) {
        if (type === 'resize') resizeListeners.delete(fn);
        return removeListener.call(this, type, fn, ...args);
      };
      function mountOperations(nav) {
        nav._bracketCardsScope = detail;
        nav._bracketTabsScope = rounds;
        _bracketGeneralView(nav, false);
        window._bracketOperationsRefresh(t, nav);
      }
      detail.hidden = true;
      mountOperations(root);
      for (let cycle = 0; cycle < 10; cycle++) {
        const nextNav = root.cloneNode(false);
        const row = root._bracketOperationsStrip;
        row._spOperationsOnResize();
        oldRows.push({ root, row, progress:root._bracketOperationsProgress, agenda:root._bracketGeneralView });
        _limparCamadasTransitóriasDaChave(rounds);
        rounds.before(nextNav);
        root = nextNav;
        mountOperations(root);
      }
      detail.hidden = false;
      window._bracketOperationsRefresh(t, root);
      await new Promise(resolve => requestAnimationFrame(resolve));
      await new Promise(resolve => setTimeout(resolve, 100));
      const onlyCurrent = () => [
        ['[data-bracket-operations-strip]',root._bracketOperationsStrip],
        ['[data-bracket-operations-progress]',root._bracketOperationsProgress],
        ['[data-bracket-general-view]',root._bracketGeneralView]
      ].every(([selector,node]) => detail.querySelectorAll(selector).length === 1 && detail.querySelector(selector) === node);
      const retired = oldRows.every(({root:old,row,progress,agenda}) => !old.isConnected && !row.isConnected &&
        !progress.isConnected && !agenda.isConnected && old._bracketOperationalOrderFrame == null &&
        row._spOperationsResizeTimer == null && !resizeListeners.has(row._spOperationsOnResize));
      const stale = oldRows[0].root;
      root.setAttribute('data-tournament-id', 'different-tournament');
      window._bracketOperationsRefresh(t, stale);
      _bracketGeneralView(stale, false);
      _bracketReconcileOperationalOrder(stale);
      root.setAttribute('data-tournament-id', t.id);
      const singleton = onlyCurrent() && retired && !oldObservers.size &&
        resizeListeners.size === 1 && !detail.querySelector('.sp-operations-replica [data-bracket-operations-strip]');
      // A nova navegação recebe a faixa ainda viva. Uma limpeza restrita ao
      // render antigo não pode matar essa faixa nem os seus handlers de ação.
      const prior = root;
      const priorScope = document.createElement('section');
      const adoptedRow = prior._bracketOperationsStrip;
      prior._bracketTabsScope = priorScope;
      rounds.before(priorScope);
      root = prior.cloneNode(false);
      rounds.before(root);
      mountOperations(root);
      _limparCamadasTransitóriasDaChave(priorScope);
      root._bracketOperationsStrip.dispatchEvent(new Event('pointerdown', { bubbles:true }));
      window.dispatchEvent(new Event('resize'));
      await new Promise(resolve => setTimeout(resolve, 110));
      const adoption = root._bracketFocusToken === 1 && adoptedRow === root._bracketOperationsStrip &&
        onlyCurrent() && resizeListeners.has(adoptedRow._spOperationsOnResize) && resizeListeners.size === 1;
      if (!singleton || !adoption) throw new Error('Faixa operacional após remontagem: ' +
        JSON.stringify({ singleton, adoption, retired, live:onlyCurrent(), observers:oldObservers.size, listeners:resizeListeners.size }));
      window.addEventListener = addListener;
      window.removeEventListener = removeListener;
      window.ResizeObserver = NativeObserver;
      const strip = root._bracketOperationsStrip;
      const simulate = strip.querySelector('[data-operations-simulate]');
      const heading = strip.querySelector('.sp-operations-courts-heading .sp-operations-section-title');
      const simulateRect = simulate.getBoundingClientRect();
      const headingRect = heading.getBoundingClientRect();
      const stripRect = strip.getBoundingClientRect();
      let next = strip.querySelector('.sp-operations-next .sp-match-card');
      const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
      const initial = { full: !!next && next.querySelectorAll('.team').length === 2 && !!next.querySelector('.sp-mc-head, .versus, .sp-match-operational'),
        nextCards: [...strip.querySelectorAll('.sp-operations-next-scroll > .sp-operations-replica')].map(card => card.getAttribute('data-operations-base-match')),
        nextLabels: [...strip.querySelectorAll('.sp-operations-next-scroll > .sp-operations-replica > .sp-operations-label')].map(label => label.textContent.trim()),
        futureAsFullCard: !!strip.querySelector('.sp-operations-next-scroll [data-operations-base-match="m2"] .sp-match-card .team'),
        noTextList: !strip.querySelector('.sp-operations-future'),
        futureScrollable: (() => { const scroller = strip.querySelector('.sp-operations-next-scroll');
          return scroller.scrollHeight > scroller.clientHeight; })(),
        stage:strip.querySelector('.sp-operations-next .sp-operations-stage')?.textContent,
        simulateVisible: simulateRect.left >= headingRect.right && simulateRect.right <= stripRect.right && simulateRect.right <= innerWidth,
        names: next.textContent.includes('A / B') && next.textContent.includes('C / D'),
        noCanonical: !document.getElementById('card-m1'), uniqueIds: ids.length === new Set(ids).size,
        linked: next.querySelector('label[for]').htmlFor === next.querySelector('input').id,
        noInline: !next.querySelector('[onclick], [oninput]'),
        courts: [...strip.querySelectorAll('.sp-operations-court-slot:not(.sp-operations-court-slot--active) > .sp-operations-label')].map(node => node.textContent) };
      const trackHeight = strip.querySelector('.sp-operations-court-track').getBoundingClientRect().height;
      const freeRect = strip.querySelector('.sp-operations-court-free').getBoundingClientRect();
      const nextRect = next.getBoundingClientRect();
      const freeHeight = freeRect.height;
      const courtLabelRect = strip.querySelector('.sp-operations-court-slot > .sp-operations-label').getBoundingClientRect();
      const availabilityRect = strip.querySelector('.sp-operations-availability').getBoundingClientRect();
      initial.geometry = { trackHeight, freeHeight, freeTop: freeRect.top, freeBottom: freeRect.bottom, nextHeight: nextRect.height, nextTop: nextRect.top, nextBottom: nextRect.bottom,
        courtLabelTop: courtLabelRect.top, availabilityTop: availabilityRect.top,
        rowHeight: strip.querySelector('.sp-operations-track').style.getPropertyValue('--sp-operations-row-height'),
        replicaHeight: strip.querySelector('.sp-operations-next .sp-operations-replica').getBoundingClientRect().height,
        trackBoxHeight: strip.querySelector('.sp-operations-track').getBoundingClientRect().height,
        nextBoxHeight: strip.querySelector('.sp-operations-next').getBoundingClientRect().height };
      initial.freeSlotFillsTrack = trackHeight > 100 && Math.abs(courtLabelRect.top - availabilityRect.top) <= 3;
      const fullSlotRect = strip.querySelector('.sp-operations-court-slot').getBoundingClientRect();
      initial.freeSlotMatchesCard = fullSlotRect.height >= nextRect.height &&
        Math.abs(freeRect.top - nextRect.top) <= 3 &&
        Math.abs(freeRect.bottom - nextRect.bottom) <= 3 &&
        Math.abs(freeRect.height - nextRect.height) <= 3;
      const openSelect = next.querySelector('select');
      const operational = next.querySelector('.sp-match-operational');
      const lastTeam = next.querySelectorAll('.team')[1];
      const okButton = operational.querySelector('.sp-match-confirm');
      const selectorWidth = openSelect.getBoundingClientRect().width;
      const okLeft = okButton.getBoundingClientRect().left;
      const originalCourtText = openSelect.options[0].textContent;
      openSelect.options[0].textContent = 'Todas as quadras ocupadas';
      initial.selectorStable = Math.abs(openSelect.getBoundingClientRect().width - selectorWidth) < 1 &&
        Math.abs(okButton.getBoundingClientRect().left - okLeft) < 1;
      initial.selectorSpacing = operational.getBoundingClientRect().top - lastTeam.getBoundingClientRect().bottom >= 8;
      openSelect.options[0].textContent = originalCourtText;
      const selectorDoesNotOpenBracket = !openSelect.hasAttribute('data-operations-open');
      openSelect.click();
      const selectorStayedInStrip = !window.opened;
      openSelect.focus();
      window._bracketOperationsRefresh(t, root);
      const selectFocusRestored = document.activeElement === openSelect &&
        strip.querySelector('.sp-operations-next select') === openSelect;
      next = strip.querySelector('.sp-operations-next .sp-match-card');
      next.querySelector('[id*="-live-"]').click();
      next.querySelector('.wo-action').click();
      next.querySelector('.open-action').click();
      openSelect.blur();
      next.querySelector('.sp-match-confirm').click();
      await Promise.resolve();
      const court = strip.querySelector('.sp-operations-court-slot:nth-child(2) .sp-operations-replica');
      const fields = [...court.querySelectorAll('input[data-operations-source-input]')];
      fields[0].value = '6'; fields[0].dispatchEvent(new Event('input', { bubbles: true }));
      fields[1].value = '3'; fields[1].dispatchEvent(new Event('input', { bubbles: true }));
      const confirmVisible = court.querySelector('[data-confirm-for]').style.display !== 'none';
      court.querySelector('[data-confirm-for]').click();
      court.querySelector('.sp-match-clock-next').click();
      window._bracketOperationsRefresh(t, root);
      const activeRect = strip.querySelector('.sp-operations-court-slot--active .sp-match-card').getBoundingClientRect();
      const footer = strip.querySelector('.sp-operations-court-slot--active .sp-operations-court-footer-actions');
      const footerRect = footer && footer.getBoundingClientRect();
      const courtSelectRect = strip.querySelector('.sp-operations-court-slot--active .sp-match-court select').getBoundingClientRect();
      const courtOkRect = strip.querySelector('.sp-operations-court-slot--active .sp-match-confirm').getBoundingClientRect();
      const stableHeights = [];
      for (let i = 0; i < 8; i++) {
        window._bracketOperationsRefresh(t, root);
        const current = strip.querySelector('.sp-operations-court-slot--active .sp-match-card');
        stableHeights.push(current.getBoundingClientRect().height);
      }
      const clockRect = strip.querySelector('.sp-operations-court-slot--active .sp-match-court-clock').getBoundingClientRect();
      const goldRect = strip.querySelector('.sp-operations-next .sp-match-card').getBoundingClientRect();
      const afterCall = { called: window.called, saved: window.saved, scoreSourceCleared: window._bracketOperationsScoreSource == null,
        nextLabel: strip.querySelector('.sp-operations-next-scroll > .sp-operations-replica > .sp-operations-label')?.textContent.trim(),
        simulateEnabled: !strip.querySelector('[data-operations-simulate]').disabled,
        clock: window.clock, live: window.live, wo: window.wo,
        opened: window.opened, confirmVisible,
        activeBottomActions: [...strip.querySelectorAll('.sp-operations-court-slot--active .sp-match-operational [data-operations-action]')]
          .map(button => button.getAttribute('data-operations-action')),
        activeHeaderActions: strip.querySelectorAll('.sp-operations-court-slot--active .sp-mc-head [data-operations-action="cancel-court"], .sp-operations-court-slot--active .sp-mc-head [data-operations-action="ended"]').length,
        clockInsideCard: clockRect.top >= activeRect.top && clockRect.bottom <= activeRect.bottom - 2 && clockRect.right <= activeRect.right - 2,
        activeBottomAligned: Math.abs(activeRect.bottom - goldRect.bottom) <= 3,
        footerOnRight: !!footerRect && footerRect.right >= activeRect.right - 20,
        footerBesideOk: !!footerRect && Math.abs(footerRect.top - courtOkRect.top) <= 4 &&
          Math.abs(courtSelectRect.top - courtOkRect.top) <= 4 && footerRect.left > courtOkRect.right,
        selectorWidth: courtSelectRect.width,
        stableHeights,
        draft: strip.querySelector('.sp-operations-court-card [data-operations-source-input="s1-m1"]').value,
        next: strip.querySelector('.sp-operations-next [data-operations-match]').getAttribute('data-operations-match') };
      window.AppStore.currentUser = { uid: 'ref' };
      window._bracketCourtReleaseCache = { sb_test: { released: { m1: '2026-10-22T18:05:00Z' } } };
      window._bracketOperationsRefresh(t, root);
      const refereeView = {
        simulateHidden: !strip.querySelector('[data-operations-simulate]'),
        visible: !!strip.querySelector('.sp-operations-next .sp-match-confirm'),
        pending: !!strip.querySelector('.sp-operations-pending [data-operations-match="m1"]'),
        pendingBottomCancel: !!strip.querySelector('.sp-operations-pending .sp-match-operational [data-operations-action="cancel-court"]'),
        pendingHeaderCancel: !!strip.querySelector('.sp-operations-pending .sp-mc-head [data-operations-action="cancel-court"]'),
        releasedCourt: !!strip.querySelector('.sp-operations-court-slot:nth-child(2) .sp-operations-court-free'),
        availableCourt: strip.querySelector('.sp-operations-availability > span').textContent
      };
      window.AppStore.currentUser = { uid: 'other' };
      window._bracketOperationsRefresh(t, root);
      const outsiderHidden = !document.querySelector('[data-bracket-operations-strip]');
      window.AppStore.currentUser = { uid:'org' };
      t.testModeEnabled = false;
      window._bracketOperationsRefresh(t, root);
      const simulateHiddenWhenTestOff = !root._bracketOperationsStrip.querySelector('[data-operations-simulate]');
      t.testModeEnabled = true;
      window._bracketOperationsRefresh(t, root);
      window._courtOperationId = () => 'series-operation';
      const originalMatches = t.matches;
      t.scheduleWindow = { days:[{ day:'2026-10-22' }] };
      const seriesMatch = (id, group, number, court) => ({ id, _gameNum:number, isMonarch:true, isTieBreak:false,
        category:'Fem A', phaseIndex:0, round:'Rodada 1', monarchGroup:group, court,
        ...(court ? { courtCalledAt:'2026-10-22T18:01:00Z', startedAt:'2026-10-22T18:01:00Z' } : {}),
        p1:'Dupla ' + number, p2:'Dupla adversária ' + number });
      t.matches = [seriesMatch('a1-1', 'A1', 1, 'Quadra 4'), seriesMatch('a1-2', 'A1', 2, ''),
        seriesMatch('a1-3', 'A1', 3, ''), seriesMatch('b1-1', 'B1', 4, 'Quadra 5'),
        seriesMatch('b1-2', 'B1', 5, ''), seriesMatch('b1-3', 'B1', 6, '')];
      window._bracketCourtReleaseCache = { sb_test: { ready:true, capabilityReady:true, released:{}, postponed:[], revision:0 } };
      const selectedSeriesState = window._bracketOperationsSelect(t);
      window._bracketOperationsRefresh(t, root);
      const seriesStrip = root._bracketOperationsStrip;
      const seriesButtons = [...seriesStrip.querySelectorAll('.sp-operations-court-slot--active [data-operations-end-mode]')];
      const seriesButtonLabels = seriesButtons.map(button => [button.textContent.trim(), button.getAttribute('data-operations-end-mode')]);
      const groupFound = window._bracketOperationsGroup(t, t.matches[0], t.matches);
      window.endActions = [];
      window._endMatchOnCourt = (...args) => window.endActions.push([args[1], args[3]]);
      seriesButtons.forEach(button => button.click());
      t.matches = originalMatches;
      delete t.scheduleWindow;
      window._bracketOperationsRefresh(t, root);
      t.phases = [{kind:'classification'}, {kind:'elimination'}];
      window._sumulaUpcomingBracket = () => ({source:'geometry',categories:[
        {category:'Categoria B',matches:[{id:'semi-b1',round:1},{id:'semi-b2',round:1},{id:'final-b',round:2}]},
        {category:'Categoria C',matches:[{id:'semi-c1',round:1},{id:'semi-c2',round:1},{id:'final-c',round:2}]}
      ]});
      window._bracketOperationsRefresh(t, root);
      const plannedCards = [...root._bracketOperationsStrip.querySelectorAll('.sp-operations-next-scroll .sp-operations-planned')];
      const plannedInControl = plannedCards.length === 6 && plannedCards.every(card =>
        card.textContent.includes('AGUARDANDO CLASSIFICAÇÃO') &&
        !card.hasAttribute('data-operations-match') &&
        [...card.querySelectorAll('button, select, input')].every(control => control.disabled));
      delete t.phases;
      delete window._sumulaUpcomingBracket;
      return { initial, afterCall, refereeView, simulateHiddenWhenTestOff, selectFocusRestored, selectorDoesNotOpenBracket,
        selectorStayedInStrip, outsiderHidden, plannedInControl, seriesButtonLabels, endActions:window.endActions,
        groupMatchCount:groupFound && groupFound.matches.length,
        selectedActiveCount:selectedSeriesState && selectedSeriesState.active.length,
        activeCardCount:seriesStrip.querySelectorAll('.sp-operations-court-slot--active .sp-operations-replica').length,
        activeSlotCount:seriesStrip.querySelectorAll('.sp-operations-court-slot--active').length,
        seriesButtonCount:seriesStrip.querySelectorAll('[data-operations-end-mode]').length,
        stripBusy:seriesStrip._spCourtBusy || 0,
        seriesModeRequest:window.seriesModeRequest };
    });
    assert(state.initial.full && state.initial.names && state.initial.noCanonical && state.initial.uniqueIds && state.initial.linked && state.initial.noInline);
    assert.deepEqual(state.initial.nextCards, ['m1', 'm2']);
    assert.deepEqual(state.initial.nextLabels, ['PRÓXIMO JOGO A CHAMAR · 1/90', 'PRÓXIMO JOGO · 2/90']);
    assert(state.initial.futureAsFullCard && state.initial.noTextList && state.initial.futureScrollable,
      'os próximos jogos são cards completos e rolam dentro da primeira coluna');
    assert.equal(state.initial.stage, 'Classificatória', 'o próximo jogo na operação mostra a etapa da rodada');
    assert(state.initial.simulateVisible, 'Simular deve aparecer ao lado de EM QUADRA, sem rolar até a última quadra');
    assert.deepEqual(state.initial.courts, ['Quadra 4', 'Quadra 5']);
    assert(state.initial.freeSlotFillsTrack, 'Quadra X deve alinhar com X quadras livres: ' + JSON.stringify(state.initial));
    assert(state.initial.freeSlotMatchesCard, 'o box vazio deve ter a mesma altura e alinhamento do card do próximo jogo: ' + JSON.stringify(state.initial));
    assert(state.initial.selectorStable && state.initial.selectorSpacing,
      'seletor e OK mantêm posição e folga após as equipes: ' + JSON.stringify(state.initial));
    assert.deepEqual(state.afterCall.called, ['sb_test', 'm1', 'Quadra 5']);
    assert.equal(state.afterCall.nextLabel, 'PRÓXIMO JOGO A CHAMAR · 2/90');
    assert(state.afterCall.simulateEnabled && state.refereeView.simulateHidden,
      'Simular habilita com jogo em quadra para a organização e não aparece para árbitro');
    assert(state.simulateHiddenWhenTestOff, 'Simular não aparece quando o teste está desligado');
    assert(state.plannedInControl, 'a linha de controle mostra seis confrontos futuros sem permitir chamadas prematuras');
    assert.deepEqual(state.afterCall.live, ['sb_test', 'm1']);
    assert.deepEqual(state.afterCall.wo, ['sb_test', 'm|m1']);
    assert.deepEqual(state.afterCall.opened, ['sb_test', 'm1']);
    assert.deepEqual(state.afterCall.saved, ['sb_test', 'm1', '6', '3']);
    assert(state.afterCall.scoreSourceCleared, 'marca de origem do placar deve ser limpa quando a gravação retorna');
    assert.deepEqual(state.afterCall.clock, ['sb_test', 'm1', 'next']);
    assert.deepEqual(state.afterCall.activeBottomActions, ['cancel-court', 'ended']);
    assert.equal(state.afterCall.activeHeaderActions, 0, 'Cancelar e Encerrado saem do cabeçalho em quadra');
    assert(state.afterCall.clockInsideCard, 'o cronômetro chamado deve caber inteiramente dentro do card');
    assert(state.afterCall.footerBesideOk && state.afterCall.selectorWidth <= 150,
      'quadra, OK, Cancelar e Encerrado devem caber na mesma linha: ' + JSON.stringify(state.afterCall));
    assert(state.afterCall.confirmVisible && state.outsiderHidden && state.selectFocusRestored &&
      state.selectorDoesNotOpenBracket && state.selectorStayedInStrip,
    'selecionar a quadra na faixa não pode abrir o card da chave');
    assert(state.afterCall.activeBottomAligned, 'cards em quadra e próximo a chamar devem alinhar pela base');
    assert(state.afterCall.footerOnRight, 'Cancelar e Encerrado ficam à direita do rodapé');
    assert(Math.max(...state.afterCall.stableHeights) - Math.min(...state.afterCall.stableHeights) <= 2,
      'a altura do card não cresce a cada atualização: ' + state.afterCall.stableHeights);
    assert.equal(state.afterCall.draft, '6');
    assert.equal(state.afterCall.next, 'm2');
    assert(state.refereeView.visible && state.refereeView.pending && state.refereeView.releasedCourt);
    assert(state.refereeView.pendingBottomCancel && !state.refereeView.pendingHeaderCancel,
      'Cancelar do placar pendente deve ficar na linha inferior, fora das setas do jogo');
    assert.match(state.refereeView.availableCourt, /2 QUADRAS LIVRES/);
    assert.deepEqual(state.seriesButtonLabels, [['Encerra','individual'], ['Bloco','block'], ['Encerra','individual'], ['Bloco','block']],
      'cada quadra do formato tem dois botões de uma palavra, sem preferência compartilhada');
    assert.deepEqual(state.endActions, [['a1-1', false], ['a1-1', true], ['b1-1', false], ['b1-1', true]],
      'Encerra e Bloco são ações independentes por série e por quadra');
    const scrollLayout = await page.evaluate(() => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      window.AppStore.currentUser = { uid: 'org' };
      t.courtNames = ['Quadra 4', 'Quadra 5', 'Quadra 6', 'Quadra 7', 'Quadra 8'];
      window._bracketCourtReleaseCache = { sb_test: { released: {} } };
      window._bracketOperationsRefresh(t, root);
      const strip = root._bracketOperationsStrip;
      const track = strip.querySelector('.sp-operations-court-track');
      const next = strip.querySelector('.sp-operations-next');
      const noPending = !strip.querySelector('.sp-operations-pending');
      const freeCount = strip.querySelector('.sp-operations-availability > span').textContent;
      const courtNames = [...strip.querySelectorAll('.sp-operations-court-slot > .sp-operations-label')].map(el => el.textContent);
      const scrollbar = strip.querySelector('.sp-operations-scrollbar');
      const scrollbarThumb = scrollbar.querySelector('.sp-operations-scrollbar-thumb');
      const scrollbarSize = { visible: !scrollbar.hidden, height: scrollbar.getBoundingClientRect().height,
        thumbHeight: scrollbarThumb.getBoundingClientRect().height, thumbWidth: scrollbarThumb.getBoundingClientRect().width };
      scrollbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
      const keyboardEnd = track.scrollLeft > 0;
      scrollbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
      const keyboardHome = track.scrollLeft === 0;
      const pinnedLeft = next.getBoundingClientRect().left;
      track.scrollLeft = 240;
      const sticky = Math.abs(next.getBoundingClientRect().left - pinnedLeft) < 1;
      const noVerticalClip = track.scrollHeight <= track.clientHeight;
      window._bracketOperationsRefresh(t, root);
      const scrollPreserved = root._bracketOperationsStrip.querySelector('.sp-operations-court-track').scrollLeft === 240;
      window._bracketCourtReleaseCache = { sb_test: { released: { m1: '2026-10-22T18:05:00Z' } } };
      window._bracketOperationsRefresh(t, root);
      const withPending = !!strip.querySelector('.sp-operations-pending [data-operations-match="m1"]');
      const courtSlot = strip.querySelector('.sp-operations-court-slot .sp-operations-court-free');
      const card = strip.querySelector('.sp-operations-next .sp-match-card');
      const aligned = Math.abs(courtSlot.getBoundingClientRect().top - card.getBoundingClientRect().top) <= 3 &&
        Math.abs(courtSlot.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom) <= 3;
      const liveTrack = strip.querySelector('.sp-operations-court-track');
      const pinned = [...strip.querySelectorAll('.sp-operations-next,.sp-operations-pending')];
      const left = pinned.map(panel => panel.getBoundingClientRect().left);
      liveTrack.scrollLeft = liveTrack.scrollWidth;
      const fixed = liveTrack.scrollLeft > 0 && pinned.every((panel, i) => Math.abs(panel.getBoundingClientRect().left - left[i]) <= 1);
      const width = liveTrack.scrollWidth, viewport = liveTrack.clientWidth;
      window._bracketCourtReleaseCache = { sb_test: { released: {} } };
      t.courtNames = ['Quadra 5'];
      window._bracketOperationsRefresh(t, root);
      const zero = strip.querySelector('.sp-operations-availability > span').textContent;
      t.courtNames = ['Quadra 4', 'Quadra 5'];
      window._bracketOperationsRefresh(t, root);
      const one = strip.querySelector('.sp-operations-availability > span').textContent;
      return { noPending, freeCount, courtNames, sticky:sticky && fixed, noVerticalClip, scrollPreserved, withPending, aligned,
        width, viewport, zero, one, scrollbarSize, keyboardEnd, keyboardHome };
    });
    assert(scrollLayout.noPending && scrollLayout.withPending, 'o painel azul só aparece com placar pendente');
    assert.equal(scrollLayout.freeCount, '4 QUADRAS LIVRES');
    assert.equal(scrollLayout.zero, 'Todas as quadras ocupadas');
    assert.equal(scrollLayout.one, '1 QUADRA LIVRE');
    assert.deepEqual(scrollLayout.courtNames, ['Quadra 4', 'Quadra 6', 'Quadra 7', 'Quadra 8']);
    assert(scrollLayout.width > scrollLayout.viewport && scrollLayout.sticky && scrollLayout.scrollPreserved,
      'só as quadras rolam horizontalmente e a posição sobrevive à atualização: ' + JSON.stringify(scrollLayout));
    assert(scrollLayout.scrollbarSize.visible && scrollLayout.scrollbarSize.height >= 16 &&
      scrollLayout.scrollbarSize.thumbHeight >= 10 && scrollLayout.scrollbarSize.thumbWidth >= 72 &&
      scrollLayout.keyboardEnd && scrollLayout.keyboardHome,
    'a barra no cabeçalho de Em quadra deve ser visível e operável por teclado: ' + JSON.stringify(scrollLayout));
    assert(scrollLayout.noVerticalClip && scrollLayout.aligned, 'a faixa não pode cortar ou desalinhavar os cards: ' + JSON.stringify(scrollLayout));
    await page.setViewportSize({ width: 600, height: 800 });
    await page.waitForTimeout(120);
    const mobileClip = await page.evaluate(() => {
      const track = document.querySelector('.sp-operations-track');
      return { height: track.clientHeight, content: track.scrollHeight, mobileHeight: getComputedStyle(track).height };
    });
    assert(mobileClip.content <= mobileClip.height, 'mobile não pode cortar cards após resize: ' + JSON.stringify(mobileClip));
    await page.evaluate(() => {
      const t = window._findTournamentById();
      t.courtNames = ['Quadra 4','Quadra 5','Quadra 6','Quadra 7','Quadra 8'];
      t.matches.push({ id:'width-active', _gameNum:3, court:'Quadra 4', courtCalledAt:'2026-10-22T18:02:00Z',
        p1:'Mariana de Almeida / Fernanda Souza', p2:'Carolina Nunes / Bianca Serrano' });
      t._nJogos = t.matches.length;
    });
    for (const layout of [
      { width:320, rows:'three' }, { width:360, zoom:1.25, rows:'three' },
      { width:600, rows:'three' }, { width:900, rows:'two' }, { width:965, rows:'two' },
      { width:1440, rows:'one' }, { width:1971, rows:'one' },
      { width:1930, container:965, rows:'two', classic:true }, { width:320, rows:'three', classic:true },
      { width:1930, zoom:2, rows:'two' }
    ]) {
      await page.setViewportSize({ width:layout.width, height:900 });
      const geometry = await page.evaluate(({zoom=1,container,classic}) => {
        document.getElementById('geometry-scrollbars')?.remove();
        if (classic) {
          const style = document.createElement('style');
          style.id = 'geometry-scrollbars';
          const lists = ':is(.sp-operations-next-scroll,.sp-operations-pending-track,.sp-operations-courts)';
          style.textContent = lists + '{scrollbar-width:auto!important}' + lists + '::-webkit-scrollbar{width:10px}';
          document.head.append(style);
        }
        const detail = document.getElementById('view-container');
        detail.style.zoom = zoom;
        detail.style.width = container ? container + 'px' : '';
        const t = window._findTournamentById();
        const root = document.querySelector('[data-bracket-tabs-root]');
        window._bracketCourtReleaseCache = { sb_test: { ready:true, released:{ m1:'2026-10-22T18:05:00Z' } } };
        window._bracketOperationsRefresh(t, root);
        const strip = root._bracketOperationsStrip;
        const panels = ['.sp-operations-next','.sp-operations-pending','.sp-operations-courts'].map(s => strip.querySelector(s));
        const cards = panels.map(p => p.querySelector('.sp-match-card'));
        const bounds = panels.map(p => p.getBoundingClientRect());
        const rects = cards.map(c => c.getBoundingClientRect());
        const track = strip.querySelector('.sp-operations-court-track');
        const top = bounds.map(r => r.top);
        const rows = Math.abs(top[0]-top[2]) <= 1 ? 'one' : Math.abs(top[0]-top[1]) <= 1 ? 'two' : 'three';
        const fixedX = bounds.map(r => r.x);
        track.scrollLeft = track.scrollWidth;
        const independent = track.scrollLeft > 0 && panels.slice(0,2).every((p,i) => Math.abs(p.getBoundingClientRect().x-fixedX[i]) <= 1);
        track.scrollLeft = 0;
        const headerFit = cards.every(card => {
          const replica = card.closest('.sp-operations-replica');
          const label = replica.querySelector('.sp-operations-label');
          label.firstChild.textContent = 'Quadra principal da classificatória feminina na categoria intermediária';
          const stage = replica.querySelector('.sp-operations-stage');
          if (stage) stage.textContent = 'Classificatória feminina de duplas · Grupo Diamante';
          const r = label.getBoundingClientRect();
          const next = label.nextElementSibling.getBoundingClientRect();
          const text = document.createRange();
          text.selectNodeContents(label.firstChild);
          const line = text.getBoundingClientRect();
          return r.bottom <= next.top + 1 && line.bottom <= r.bottom + 1 && [...label.children].every(el =>
            el.getBoundingClientRect().left >= line.right - 1 && el.getBoundingClientRect().right <= r.right + 1);
        });
        const beforeClip = strip.querySelector('.sp-operations-track');
        const list = strip.querySelector('.sp-operations-next-scroll');
        return { rows, gutter:list.offsetWidth-list.clientWidth, widths:rects.map(r => r.width/zoom), cardTops:rects.map(r => r.top),
          heights:rects.map(r=>r.height/zoom), independent, headerFit,
          clipped:beforeClip.scrollWidth > beforeClip.clientWidth+1 || beforeClip.scrollHeight > beforeClip.clientHeight+1 };
      }, layout);
      const msg = JSON.stringify({layout,geometry});
      assert.equal(geometry.rows,layout.rows,msg);
      if (layout.classic) assert(geometry.gutter >= 10,msg);
      assert(Math.max(...geometry.widths)-Math.min(...geometry.widths) <= 1, msg);
      assert(Math.max(...geometry.heights)-Math.min(...geometry.heights) <= 3, msg);
      if (layout.width >= 600) assert(geometry.widths.every(w=>Math.abs(w-380) <= 1),msg);
      if (layout.rows === 'one') assert(Math.max(...geometry.cardTops)-Math.min(...geometry.cardTops) <= 3,msg);
      assert(geometry.independent && geometry.headerFit && !geometry.clipped,msg);
    }
    await page.evaluate(() => {
      const t = window._findTournamentById();
      t.matches.pop();
      t.courtNames = ['Quadra 4','Quadra 5'];
      t._nJogos = t.matches.length;
      document.getElementById('view-container').style.cssText = '';
    });
    const futureCard = await page.evaluate(() => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      const originalRender = window.renderMatchCard;
      t.matches[1].p2 = 'TBD';
      window.renderMatchCard = function (m, canEnter, tid, num, compact, pending, opts) {
        if (m.id === 'm2') window.__futureCardAccess = { canEnter, readOnly:!!(opts && opts.readOnly) };
        return originalRender.apply(this, arguments);
      };
      window._bracketOperationsRefresh(t, root);
      const strip = root._bracketOperationsStrip;
      const result = { card:!!strip.querySelector('.sp-operations-next .sp-match-card'),
        id:strip.querySelector('.sp-operations-next [data-operations-match]')?.getAttribute('data-operations-match'),
        stage:strip.querySelector('.sp-operations-next .sp-operations-stage')?.textContent,
        access:window.__futureCardAccess };
      t.matches[1].p2 = 'G / H';
      window.renderMatchCard = originalRender;
      window._bracketOperationsRefresh(t, root);
      return result;
    });
    assert(futureCard.card && futureCard.id === 'm2' && futureCard.access.readOnly && !futureCard.access.canEnter,
      'jogo futuro com vaga pendente aparece como card completo sem liberar ações: ' + JSON.stringify(futureCard));
    const scrollAfterRefresh = await page.evaluate(() => {
      document.getElementById('view-container').style.paddingTop = '650px';
      document.getElementById('rounds').style.height = '1600px';
      window.scrollTo(0, 350);
      const before = window.scrollY;
      const root = document.querySelector('[data-bracket-tabs-root]');
      root._bracketOperationsStrip.querySelector('.sp-operations-court-track').scrollLeft = 180;
      const leftBefore = root._bracketOperationsStrip.querySelector('.sp-operations-court-track').scrollLeft;
      window._bracketOperationsRefresh(window._findTournamentById(), root);
      return { before, after: window.scrollY, leftBefore, left: root._bracketOperationsStrip.querySelector('.sp-operations-court-track').scrollLeft };
    });
    assert.equal(scrollAfterRefresh.after, scrollAfterRefresh.before, 'atualização da faixa preserva a posição vertical');
    assert.equal(scrollAfterRefresh.left, scrollAfterRefresh.leftBefore, 'atualização da faixa preserva a posição horizontal');
    const toggleStart = source.indexOf('window._toggleMyMatches = function(checked) {');
    const toggleEnd = source.indexOf('// ── PINTAR EM ETAPAS', toggleStart);
    assert(toggleStart > 0 && toggleEnd > toggleStart);
    await page.addScriptTag({ content: source.slice(toggleStart, toggleEnd) });
    const filterFocus = await page.evaluate(async () => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      window.AppStore.currentUser = { uid: 'org' };
      window._bracketOperationsRefresh(t, root);
      let jumps = 0;
      window._bracketClearSearchForHeaderFilter = () => {};
      window._applyMyMatchesFilter = () => {};
      window._bracketSyncHeaderFilterButtons = () => {};
      window._bracketTabsRevealFilteredMatch = () => { jumps++; };
      window._bracketEntryTarget = () => ({ scrollIntoView: () => { jumps++; } });
      window._reflowChrome = () => {};
      window.scrollTo(0, 350);
      const before = window.scrollY;
      window._toggleMyMatches(true);
      window._toggleMyMatches(false);
      await new Promise(resolve => setTimeout(resolve, 80));
      const operational = { jumps, before, after: window.scrollY, visible: !!root._bracketOperationsStrip };
      window.AppStore.currentUser = { uid: 'other' };
      window._bracketOperationsRefresh(t, root);
      jumps = 0;
      window._toggleMyMatches(true);
      await new Promise(resolve => setTimeout(resolve, 80));
      return { operational, participantJumps: jumps, participantHasStrip: !!root._bracketOperationsStrip };
    });
    assert.deepEqual(filterFocus.operational, { jumps: 0, before: 350, after: 350, visible: true },
      'alternar Só meus jogos não move nem oculta a faixa operacional: ' + JSON.stringify(filterFocus));
    assert(filterFocus.participantJumps > 0 && !filterFocus.participantHasStrip,
      'participante sem faixa conserva o foco anterior: ' + JSON.stringify(filterFocus));
    const bestOfThree = await page.evaluate(() => {
      const op = document.createElement('div');
      op.innerHTML = '<button data-confirm-for="m3" style="display:none">✓</button>' +
        '<input data-operations-source-input="s1-m3"><input data-operations-source-input="s2-m3">';
      const fields = [...op.querySelectorAll('input')];
      fields[0].value = '6';
      _bracketOperationsSyncReplicaScore(op, 'm3');
      const missingSideHidden = op.querySelector('button').style.display === 'none';
      fields[1].value = '0';
      _bracketOperationsSyncReplicaScore(op, 'm3');
      const firstSetReady = op.querySelector('button').style.display !== 'none';
      fields[0].value = '';
      _bracketOperationsSyncReplicaScore(op, 'm3');
      return { missingSideHidden, firstSetReady, clearingHides: op.querySelector('button').style.display === 'none' };
    });
    assert.deepEqual(bestOfThree, { missingSideHidden: true, firstSetReady: true, clearingHides: true });
    const nextSetButton = await page.evaluate(() => {
      const op = document.createElement('div');
      op.innerHTML = '<button data-confirm-for="m3" style="display:none">✓</button>' +
        '<input class="sp-set-inp--live" data-operations-source-input="s1-m3">' +
        '<input class="sp-set-inp--live" data-operations-source-input="s2-m3">' +
        '<input class="sp-set-inp--live" data-operations-source-input="s1-m3-1" value="6">' +
        '<input class="sp-set-inp--live" data-operations-source-input="s2-m3-1" value="4">';
      _bracketOperationsSyncReplicaScore(op, 'm3');
      return op.querySelector('button').style.display !== 'none';
    });
    assert.equal(nextSetButton, true, 'a réplica oferece Confirmar se um set seguinte foi preenchido');
    const narrow = await browser.newPage();
    await narrow.addStyleTag({ path:'css/bracket.css' });
    await narrow.addScriptTag({ path:'js/domain/match-timing.js' });
    await narrow.addScriptTag({ content:source.slice(source.indexOf('window._spCourtClockHtml ='), source.indexOf('// ─── Formação de duplas',source.indexOf('window._spRefreshCourtClocks = function'))) });
    for (const width of [320, 360]) {
      await narrow.setViewportSize({ width, height:900 });
      for (const zoom of [1, 1.25]) {
        for (const theme of ['light','dark']) {
          const result = await narrow.evaluate(({ zoom, theme }) => {
            window._safeHtml = String;
            document.documentElement.style.zoom = String(zoom);
            document.documentElement.dataset.theme = theme;
            const clock = window._spCourtClockHtml(1000, {}, 2000, 'tour1', 'm1', true);
            const card = '<article class="sp-match-card" style="padding:8px;box-sizing:border-box"><div style="display:flex;flex-wrap:wrap">' + clock + '</div></article>';
            document.body.innerHTML = '<div class="sp-operations-track"><div class="sp-operations-next"></div><div class="sp-operations-pending"></div><div class="sp-operations-courts"><div>Em quadra</div><div class="sp-operations-court-track">' +
              [1,2,3].map(() => '<div class="sp-operations-court-slot"><span>Quadra</span><div class="sp-operations-replica">' + card + '</div></div>').join('') + '</div></div></div>' + card;
            const track = document.querySelector('.sp-operations-court-track');
            track.scrollLeft = track.scrollWidth;
            const cards = [track.lastElementChild.querySelector('article'), document.body.lastElementChild];
            return cards.every(card => {
              const timer = card.querySelector('.sp-match-call-timer');
              timer.textContent = '04:47:51';
              const bounds = card.getBoundingClientRect();
              const parts = [...card.querySelectorAll('.sp-match-clock-action, .sp-match-clock-label, .sp-match-call-timer')];
              return track.scrollLeft > 0 && document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 &&
                parts.every(el => {
                  const rect = el.getBoundingClientRect();
                  return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 &&
                    (!el.matches('button') || (rect.width >= 44 && rect.height >= 44));
                }) && timer.scrollWidth <= timer.clientWidth + 1;
            });
          }, { zoom, theme });
          assert(result, 'relógio e controles dentro dos cards de chave e quadra em ' + width + 'px zoom ' + zoom + ' tema ' + theme);
        }
      }
    }
    for (const theme of ['light','dark']) {
      const phases = await narrow.evaluate(theme => {
        document.documentElement.dataset.theme=theme;
        document.documentElement.style.zoom='';
        const t={callTime:1,warmupTime:1,gameDuration:1};
        const start=Date.now();
        document.body.innerHTML='<div class="sp-match-operational">'+window._spCourtClockHtml(start,t,start,'t','m',true)+'</div>'+
          '<div class="sp-match-operational"><button class="sp-match-clock-action" data-tie-action="clock-restart">'+
          _spCourtClockIcon(false)+'</button>'+window._spCourtClockHtml(start,t,start,'t','tie',false)+'</div>';
        const realNow=Date.now;
        try {
          return [0,60000,120000,180000].map(offset=>{
            Date.now=()=>start+offset;
            window._spRefreshCourtClocks();
            const buttons=[...document.querySelectorAll('.sp-match-clock-action')];
            const style=getComputedStyle(buttons[0],'::before');
            const rgb=style.backgroundColor.match(/\d+/g).map(Number);
            const linear=rgb.map(c=>{const v=c/255; return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
            return { count:buttons.length, fill:style.backgroundColor,
              contrast:1.05/(.05+.2126*linear[0]+.7152*linear[1]+.0722*linear[2]),
              fits:buttons.every(b=>{
                const disc=getComputedStyle(b,'::before'),glyph=b.querySelector('svg'),r=b.getBoundingClientRect();
                return disc.width==='27px' && disc.height==='27px' && disc.backgroundColor===style.backgroundColor &&
                  getComputedStyle(glyph).color==='rgb(255, 255, 255)' && glyph.getBoundingClientRect().width===17 &&
                  glyph.getBoundingClientRect().height===17 && r.width===44 && r.height===44 &&
                  document.elementFromPoint(r.left+2,r.top+22)===b;
              }) };
          });
        } finally { Date.now=realNow; }
      },theme);
      assert.deepEqual(phases.map(p=>p.fill),['rgb(3, 70, 108)','rgb(161, 98, 7)','rgb(21, 128, 61)','rgb(185, 28, 28)']);
      assert.deepEqual(phases.map(p=>p.count),[3,3,2,2]);
      assert(phases.every(p=>p.fits && p.contrast>=4.5),JSON.stringify({theme,phases}));
    }
    await narrow.close();
    const endStart = source.indexOf('function _courtOperationId()');
    const endStop = source.indexOf('function _syncMatchCourtCopies(', endStart);
    assert(endStart > 0 && endStop > endStart);
    await page.addScriptTag({ content: source.slice(endStart, endStop) });
    await page.addScriptTag({ path:'js/firebase-db.js' });
    const draw = fs.readFileSync('js/views/tournaments-draw.js', 'utf8');
    await page.addScriptTag({ content:draw.slice(draw.indexOf('window._callCF = function'), draw.indexOf('// v1.7: lançamento de placar')) });
    const endFeedback = await page.evaluate(async () => {
      const calls = [], notices = [], confirmations = [];
      window.showConfirmDialog = (title, message, onConfirm) => { confirmations.push([title, message]); onConfirm(); };
      window.showNotification = (...args) => notices.push(args);
      window.firebase = {
        app:() => ({ options:{ projectId:'scoreplace-app' } }),
        auth:() => ({ currentUser:{ getIdToken:async () => 'test-id' } }),
        appCheck:() => ({ getToken:async () => ({ token:'test-app-check' }) })
      };
      window.ScoreplaceOperationRouter = { names:['endMatchOnCourt'], call:(name, payload, headers) => {
        calls.push([name, payload, headers]);
        return Promise.resolve({ ok:true, releasedMatchIds:payload.monarchEndWholeBlock ? ['m2','m3','m4'] : ['m1'] });
      } };
      await window._endMatchOnCourt('tour_test', 'm1', null, false);
      await window._endMatchOnCourt('sb_test', 'm2', null, true);
      window.ScoreplaceOperationRouter.call = () => Promise.reject(new Error('falha de rede'));
      try { await window._endMatchOnCourt('tour_test', 'm3'); } catch (_) {}
      return { calls, notices, confirmations };
    });
    for (const [, , headers] of endFeedback.calls) {
      assert.deepEqual(headers, { 'Content-Type':'application/json', Authorization:'Bearer test-id', 'X-Firebase-AppCheck':'test-app-check' });
    }
    assert(endFeedback.notices.some(args => args[0] === 'Bloco encerrado' && args[1] === '3 jogos enviados para Placares pendentes.' && args[2] === 'success'));
    assert.equal(endFeedback.calls[0][1].sandbox, false);
    assert.equal(endFeedback.calls[1][1].sandbox, true);
    assert.equal(endFeedback.calls[0][1].monarchEndWholeBlock, false, 'Encerra envia intenção individual mesmo com preferência antiga');
    assert.equal(endFeedback.calls[1][1].monarchEndWholeBlock, true, 'Bloco envia intenção explícita de bloco');
    assert.match(endFeedback.confirmations[0][1], /Placares pendentes.*demais jogos permanecem em suas quadras/i);
    assert.match(endFeedback.confirmations[1][1], /jogos restantes.*Placares pendentes/i);
    assert(endFeedback.notices.some(args => args[0] === 'Quadra liberada' && args[2] === 'success'));
    assert(endFeedback.notices.some(args => args[0] === 'Quadra não liberada' && args[2] === 'error'));
    const courtDialog = await page.evaluate(async () => {
      let opens = 0, writes = 0, callbacks;
      window.ScoreplaceOperationRouter = { names:['endMatchOnCourt'], call: () => { writes++; return Promise.resolve({ ok:true }); } };
      window.showConfirmDialog = (_title, _message, ok, cancel) => {
        const old = document.getElementById('custom-confirm-dialog');
        if (old) old.remove();
        const dialog = document.createElement('div');
        dialog.id = 'custom-confirm-dialog'; document.body.appendChild(dialog);
        callbacks = { ok, cancel, dialog }; opens++;
      };
      const first = window._endMatchOnCourt('tour_test', 'cancelled');
      const duplicate = window._endMatchOnCourt('tour_test', 'cancelled');
      const duplicated = opens === 1 && await duplicate === null;
      callbacks.cancel(); callbacks.dialog.remove();
      const cancelled = await first === null && writes === 0;
      const replaced = window._endMatchOnCourt('tour_test', 'replaced');
      window.showConfirmDialog('Outro diálogo', '', () => {}, () => {});
      const replacementSettled = await Promise.race([replaced.then(x => x === null), new Promise(r => setTimeout(() => r(false), 500))]);
      const retried = window._endMatchOnCourt('tour_test', 'replaced');
      const reopens = opens === 4;
      callbacks.ok(); callbacks.ok();
      await retried;
      return { duplicated, cancelled, replacementSettled, reopens, writes };
    });
    assert.deepEqual(courtDialog, { duplicated: true, cancelled: true, replacementSettled: true, reopens: true, writes: 1 });
    // Exercita também o renderizador real: a faixa não pode passar apenas no
    // stub se uma mudança futura quebrar o caminho opts.idScope.
    const real = await browser.newPage();
    try {
      await real.addScriptTag({ path: 'js/domain/court-occupancy.js' });
      await real.addScriptTag({ path: 'js/domain/match-timing.js' });
      await real.addScriptTag({ path: 'js/domain/next-match.js' });
      await real.addScriptTag({ path: 'js/views/bracket-model.js' });
      await real.addScriptTag({ content: source });
      const names = [...new Set((source.slice(source.indexOf('function renderMatchCard('), source.indexOf('// ─── Highlight winner based on score'))
        .match(/window\._[A-Za-z0-9_]+/g) || []).map(value => value.slice(7)))];
      const rendered = await real.evaluate(names => {
        const match = { id: 'm-real', p1: 'A / B', p2: 'C / D', category: 'Fem Light', court: 'Quadra 4', scheduledAt: '2026-10-22T18:00:00Z' };
        const tournament = { id: 'sb_real', matches: [match], courtNames: ['Quadra 4'], format: 'Liga', scoring: { type: 'simple' } };
        for (const name of names) if (typeof window[name] !== 'function') window[name] = () => null;
        window.AppStore = { currentUser: { uid: 'org' }, tournaments: [tournament] };
        window._findTournamentById = () => tournament;
        window._safeHtml = value => String(value);
        window._spCor = value => value;
        window._t = value => value;
        window._scoringUsesSets = () => false;
        window._bracketIsPendingMatch = () => false;
        window._isConcentratedTournament = () => true;
        window._souOrganizador = () => true;
        window._isUserAuthority = () => true;
        window._matchSetPlan = () => ({ multi: false, columns: [] });
        const standard = document.createElement('template');
        standard.innerHTML = window.renderMatchCard(match, true, tournament.id, 1, false, null);
        const replica = document.createElement('template');
        replica.innerHTML = window.renderMatchCard(match, true, tournament.id, 1, false, null, { idScope: 'operations-m-real' });
        const a = standard.content.firstElementChild, b = replica.content.firstElementChild;
        return { sameTeams: a.querySelectorAll('.sp-mc-sc').length === b.querySelectorAll('.sp-mc-sc').length,
          sameStructure: a.querySelectorAll('*').length === b.querySelectorAll('*').length,
          operational: !!a.querySelector('.sp-match-operational') === !!b.querySelector('.sp-match-operational'),
          scoped: b.id === 'operations-m-real-card-m-real',
          clean: !b.querySelector('[onclick],[oninput],[onchange]') };
      }, names);
      assert.deepEqual(rendered, { sameTeams: true, sameStructure: true, operational: true, scoped: true, clean: true });
      const pencil = await real.evaluate(() => {
        const tournament = {id:'sb_real',matches:[]};
        window._findTournamentById = () => tournament;
        window._souOrganizador = () => true;
        let edits = 0, opens = 0;
        window._openTournamentAthleteEditor = () => { edits++; };
        window._bracketOperationsOpen = () => { opens++; };
        const host = document.createElement('div');
        host.innerHTML = _bracketScopeReplicaHtml('<article id="card-edit"><button type="button" class="sp-athlete-edit" data-athlete-edit-slot="1" data-tournament="sb_real" data-manual-id="manual-a" data-category="Fem Light" data-name="Pessoa A" onclick="window._openTournamentAthleteEditor()">✎</button></article>','edit-replica');
        host.setAttribute('data-operations-open', '1');
        host.addEventListener('click', () => { opens++; });
        document.body.appendChild(host);
        const button = host.querySelector('.sp-athlete-edit');
        const marked = button?.hasAttribute('data-athlete-edit-slot') && !button.hasAttribute('data-operations-open');
        button?.click(); host.remove();
        return {marked,edits,opens};
      });
      assert.deepEqual(pencil,{marked:true,edits:1,opens:0},
        'lápis na réplica abre o editor da pessoa sem saltar para a chave');
      const plannedRenderer = await real.evaluate(() => {
        const originals = { _t:window._t, _endMatchOnCourt:window._endMatchOnCourt,
          _saveResultInline:window._saveResultInline, _callCF:window._callCF, fetch:window.fetch };
        window._t = (key, values) => key === 'bracket.matchNum' ? 'JOGO ' + values.n : key;
        const match = { id:'preview-final', p1:'TBD', p2:'TBD',
          category:'Fem A', scheduledAt:'2026-12-06T18:00:00Z', court:'Quadra 1' };
        const tournament = { id:'sb_real', matches:[], courtNames:['Quadra 1'], format:'Liga',
          scoring:{ type:'simple' }, scheduleWindow:{ days:[{ day:'2026-12-06' }] } };
        window._findTournamentById = () => tournament;
        const host = document.createElement('div');
        host.innerHTML = window.renderMatchCard(match, false, tournament.id, 117, false, null,
          { readOnly:true, planned:true, plannedLabels:['Vencedor do Grupo G1','Vencedor do Grupo G2'], idScope:'planned-final' });
        const fallbackHost = document.createElement('div');
        fallbackHost.innerHTML = window.renderMatchCard({...match,p1:'Origem 1',p2:'Origem 2',court:''}, false,
          tournament.id, 118, false, null, {readOnly:true,planned:true});
        document.body.appendChild(host);
        const card = host.querySelector('.sp-match-card');
        const controls = [...card.querySelectorAll('button, select, input, textarea')];
        const calls = [];
        window._endMatchOnCourt = () => calls.push('end');
        window._saveResultInline = () => calls.push('save');
        window._callCF = () => calls.push('network');
        window.fetch = () => calls.push('fetch');
        controls.forEach(control => control.click());
        const result = { canonical:card.querySelectorAll('.sp-mc-team-row').length === 2 &&
            card.querySelectorAll('.sp-mc-sc').length === 2 && !!card.querySelector('.sp-mc-head') &&
            !!card.querySelector('.sp-match-operational'),
          number:card.textContent.includes('JOGO 117'),
          sides:card.textContent.includes('Grupo G1') && card.textContent.includes('Grupo G2'),
          fallback:fallbackHost.textContent.includes('Origem 1') && fallbackHost.textContent.includes('Origem 2') &&
            fallbackHost.querySelector('select')?.textContent==='Quadra a definir',
          court:card.querySelector('select')?.textContent==='Quadra 1',
          controls:controls.length === 4 && controls.every(control => control.disabled),
          safe:!card.querySelector('[id], [onclick], [onchange], [oninput], [data-players], [data-team-names], [data-player-uids], [data-my-match], [data-match-id]'),
          calls };
        Object.assign(window, originals);
        host.remove();
        return result;
      });
      assert.deepEqual(plannedRenderer, { canonical:true, number:true, sides:true, fallback:true, court:true, controls:true, safe:true, calls:[] },
        'a final prevista reaproveita o card completo sem ações nem identidade de jogo real');
      const courtState = await real.evaluate(async () => {
        const target = { id: 'court-target', p1: 'A / B', p2: 'C / D', category: 'Fem Light',
          court: 'Quadra 4', scheduledAt: new Date().toISOString() };
        const occupant = { id: 'court-occupant', court: 'Quadra 4', courtCalledAt: new Date().toISOString() };
        const t = { id: 'sb_court', matches: [target, occupant], courtNames: ['Quadra 4', 'Quadra 5'],
          format: 'Liga', scoring: { type: 'simple' } };
        window._findTournamentById = () => t;
        const card = html => { const el = document.createElement('div'); el.innerHTML = html; document.body.appendChild(el); return el; };
        const first = card(window.renderMatchCard(target, true, t.id, 1, false, null));
        const second = card(window.renderMatchCard(target, true, t.id, 1, false, null, { idScope: 'court-copy' }));
        const selectors = () => [first, second].map(el => el.querySelector('.sp-match-court select'));
        const initial = selectors().map(el => ({ value: el.value, red: el.classList.contains('sp-court-placeholder-busy'),
          occupiedDisabled: el.querySelector('option[value="Quadra 4"]').disabled,
          okDisabled: el.closest('.sp-match-operational').querySelector('.sp-match-confirm').disabled }));
        window._callCF = () => Promise.reject(new Error('falha simulada'));
        selectors()[0].value = 'Quadra 5';
        try { await window._assignMatchCourtFromSelect(selectors()[0], t.id, target.id); } catch (e) {}
        const rollback = selectors().map(el => [el.value, el.getAttribute('data-persisted-court')]);
        window._callCF = () => Promise.resolve({ data: { ok: true, changed: true } });
        selectors()[0].value = 'Quadra 5';
        await window._assignMatchCourtFromSelect(selectors()[0], t.id, target.id);
        const saved = selectors().map(el => [el.value, el.getAttribute('data-persisted-court')]);
        return { initial, rollback, saved, modelCourt: target.court };
      });
      assert(courtState.initial.every(x => x.value === 'Quadra 5' && !x.red && !x.occupiedDisabled && !x.okDisabled), JSON.stringify(courtState));
      assert.deepEqual(courtState.rollback, [['Quadra 5', 'Quadra 4'], ['Quadra 5', 'Quadra 4']]);
      assert.deepEqual(courtState.saved, [['Quadra 5', 'Quadra 5'], ['Quadra 5', 'Quadra 5']]);
      assert.equal(courtState.modelCourt, 'Quadra 5');
      const calledCourt = await real.evaluate(() => {
        window._isConcentratedTournament = () => true;
        window._isUserAuthority = () => true;
        const match = { id:'called-five', p1:'A / B', p2:'C / D', category:'Fem Light',
          court:'Quadra 5', courtCalledAt:new Date().toISOString() };
        const tournament = { id:'sb_called_five', matches:[match], courtNames:Array.from({length:6},(_,i)=>'Quadra '+(i+1)), callTime:5,
          scheduleWindow:{days:[{day:'2026-12-22',startTime:'09:00',endTime:'18:00'}]},
          format:'Liga', scoring:{type:'simple'} };
        window._findTournamentById = () => tournament;
        document.body.innerHTML = window.renderMatchCard(match, true, tournament.id, 11, false, null,
          { preferredCourt:'Quadra 1' });
        const select = document.querySelector('select[data-active-court-change="called-five"]');
        const rendered = select.value;
        _syncMatchCourtCopies(tournament.id, match.id, 'Quadra 1');
        const refreshed = select.value;
        const other = { id:'other-five', p1:'E / F', p2:'G / H', court:'Quadra 5', courtCalledAt:new Date().toISOString() };
        tournament.matches.push(other);
        _syncMatchCourtCopies(tournament.id, match.id, 'Quadra 1');
        const occupied = { value:select.value, option:select.querySelector('option[value="Quadra 5"]').disabled,
          selected:select.querySelector('option[value="Quadra 5"]').selected };
        return {rendered, refreshed, occupied};
      });
      assert.deepEqual(calledCourt, {rendered:'Quadra 5',refreshed:'Quadra 5',
        occupied:{value:'Quadra 5',option:false,selected:true}},
        'jogo chamado mantém a quadra real no seletor mesmo após refresh e conflito de dados');
      const races = await real.evaluate(async () => {
        const tick = () => new Promise(resolve => setTimeout(resolve, 0));
        async function scenario(mode) {
          const target = { id:'change', court:'Quadra 1', p1:'A', p2:'B', scheduledAt:new Date().toISOString() };
          const other = { id:'other', court:'Quadra 4', p1:'C', p2:'D' };
          const t = { id:'sb_race', matches:[target, other], courtNames:['Quadra 1','Quadra 2','Quadra 3','Quadra 4'], scoring:{ type:'simple' } };
          window._findTournamentById = () => t;
          const calls = [], deferred = [], errors = [];
          window.showNotification = (title, message, type) => { if (type === 'error') errors.push(message); };
          window._callCF = (_name, payload) => {
            calls.push([payload.matchId, payload.court, !!payload.confirmCall]);
            return new Promise((resolve, reject) => deferred.push({ resolve, reject }));
          };
          document.body.innerHTML = window.renderMatchCard(target, true, t.id, 1, false, null);
          const select = document.querySelector('.sp-match-court select');
          const button = document.querySelector('button.sp-match-confirm');
          function choose(value) {
            select.value = value;
            select.dispatchEvent(new Event('change', { bubbles:true }));
          }
          choose('Quadra 2');
          choose('Quadra 3');
          await tick();
          const before = calls.slice();
          _syncMatchCourtCopies(t.id, target.id);
          button.click();
          window._confirmMatchCourtCall(button, t.id, target.id);
          deferred[0].resolve({ data:{ ok:true } });
          await tick();
          const interim = [select.value, select.dataset.persistedCourt, button.disabled];
          if (mode === 'occupied') { other.court = 'Quadra 3'; other.courtCalledAt = new Date().toISOString(); }
          if (mode === 'failure') deferred[1].reject(new Error('erro de atribuição'));
          else deferred[1].resolve({ data:{ ok:true } });
          await tick();
          const duringCall = button.disabled;
          if (deferred[2]) {
            if (mode === 'occupied') deferred[2].reject(new Error('Quadra ocupada. Escolha uma quadra livre.'));
            else deferred[2].resolve({ data:{ ok:true, courtCalledAt:new Date().toISOString() } });
          }
          await tick();
          return { before, calls, interim, duringCall, value:select.value, persisted:select.dataset.persistedCourt,
            called:!!target.courtCalledAt, other:other.court, errors };
        }
        const success = await scenario('success');
        const failure = await scenario('failure');
        const occupied = await scenario('occupied');
        return { success, failure, occupied };
      });
      const assignments = [['change','Quadra 2',false], ['change','Quadra 3',false]];
      for (const race of Object.values(races)) {
        assert.deepEqual(race.before, assignments.slice(0, 1), 'segunda troca aguarda a primeira');
        assert.deepEqual(race.interim, ['Quadra 3', 'Quadra 2', true], 'resposta anterior preserva seleção e bloqueio do OK');
      }
      assert.deepEqual(races.success.calls, [...assignments, ['change','Quadra 3',true]]);
      assert(races.success.called && races.success.duringCall && !races.success.errors.length, JSON.stringify(races.success));
      assert.equal(races.success.other, 'Quadra 4');
      assert.deepEqual(races.failure.calls, assignments);
      assert.deepEqual([races.failure.value, races.failure.persisted, races.failure.called], ['Quadra 2','Quadra 2',false]);
      assert(races.failure.errors.includes('erro de atribuição'));
      assert.deepEqual(races.occupied.calls, assignments);
      assert(!races.occupied.called && races.occupied.errors.some(message => /Quadra ocupada/.test(message)) && races.occupied.other === 'Quadra 3',
        'servidor pode recusar a chamada se a quadra foi ocupada durante a confirmação');
      await real.addStyleTag({path:'css/bracket.css'});
      const conflicts = await real.evaluate(async () => {
        document.body.innerHTML = '<main id="view-container"><section id="tourn-grid-container"></section><nav data-bracket-tabs-root="1" data-tournament-id="sb_conflict"></nav></main>';
        window._t = (key,params) => key === 'bracket.allCourtsOccupied' ? 'Todas as quadras ocupadas' : key === 'bracket.playerInCourt' ? 'Atleta em quadra' : key === 'bracket.matchNum' ? 'JOGO '+params.n : key;
        window._bracketEnsureCourtReleaseListener = window._bracketEnsureCourtCapability = () => {};
        window._tournamentResultsComplete = () => false;
        window._resultEntryIncludes = () => false;
        window._idMapGet = (_t, map, who) => map[typeof who === 'object' ? who.uid || 'manual:' + who.manualParticipantId : who];
        const target = {id:'candidate',p1:'Ana / Bia',p2:'Cris / Dani',team1Uids:['a','b'],team2Uids:['c','d'],
          court:'Quadra 2',category:'A',_gameNum:2,scheduledAt:new Date().toISOString()};
        const active = {id:'occupied',p1:'Ana / Eva',p2:'Fabi / Gabi',team1Uids:['a','e'],team2Uids:['f','g'],
          court:'Quadra 1',courtCalledAt:new Date().toISOString(),_gameNum:1};
        const t = {id:'sb_conflict',creatorUid:'org',format:'Liga',scoring:{type:'simple'},matches:[active,target],_nJogos:2,
          courtNames:['Quadra 1','Quadra 2','Quadra 3'],
          checkedIn:{a:Date.now(),b:Date.now(),c:Date.now(),d:Date.now()}};
        window._findTournamentById = () => t;
        window._bracketCourtReleaseCache = {[t.id]:{ready:true,revision:0,released:{},postponed:[],postponedReady:[]}};
        const root = document.querySelector('[data-bracket-tabs-root]');
        let calls = 0; window._callCF = () => {calls++;return Promise.resolve({data:{ok:true,courtCalledAt:new Date().toISOString()}});};
        window._bracketOperationsRefresh(t,root);
        const find = () => root._bracketOperationsStrip.querySelector('.sp-operations-next [data-match-player-id="candidate"]');
        const read = () => {const card=find();return {border:getComputedStyle(card).borderTopColor,
          striped:getComputedStyle(card,'::after').backgroundImage.includes('repeating-linear-gradient'),
          backgroundImage:getComputedStyle(card).backgroundImage,
          parentClass:card.parentElement.className, ancestorClass:card.closest('.sp-operations-replica').className,
          disabled:card.querySelector('.sp-match-confirm').disabled,selectDisabled:card.querySelector('select').disabled,
          warning:card.closest('.sp-operations-replica').querySelector('[data-operations-availability-label]').textContent,
          presenceWarning:!!card.closest('.sp-operations-replica').querySelector('.sp-operations-presence-warning'),
          court:card.querySelector('select').value};};
        const initial = read();
        const button = find().querySelector('.sp-match-confirm');button.disabled=false;
        await window._confirmMatchCourtCall(button,t.id,target.id);
        const blockedCalls = calls;
        window._bracketCourtReleaseCache[t.id].released.occupied = new Date().toISOString();
        window._bracketOperationsRefresh(t,root);
        const released = read();
        // Preserve the same nodes while a court select has focus: occupancy
        // changes must still disable it and restore it without a reload.
        const focused = find().querySelector('select');focused.value='Quadra 3';focused.focus();
        delete window._bracketCourtReleaseCache[t.id].released.occupied;
        window._bracketOperationsRefresh(t,root);
        const focusedBlocked = read();
        const sameSelect = focused === find().querySelector('select');
        window._bracketCourtReleaseCache[t.id].released.occupied = new Date().toISOString();
        window._bracketOperationsRefresh(t,root);
        const focusedReleased = read();
        focused.blur();
        // Todos ocupados, sem nenhum dos quatro atletas da próxima partida.
        const holders=t.courtNames.map((court,i)=>({id:'holder-'+i,p1:'Livre '+i+' A / Livre '+i+' B',p2:'Livre '+i+' C / Livre '+i+' D',court,courtCalledAt:new Date().toISOString(),_gameNum:10+i}));
        t.matches.push(...holders);window._bracketOperationsRefresh(t,root);
        const full=read();const initialFullHtml=window.renderMatchCard(target,true,t.id,2);
        const focusFull=find().querySelector('select');focusFull.focus({preventScroll:true});
        window._bracketCourtReleaseCache[t.id].released['holder-2']=new Date().toISOString();
        window._bracketOperationsRefresh(t,root);const freedWithoutPlayer=read();
        delete window._bracketCourtReleaseCache[t.id].released['holder-2'];
        window._bracketOperationsRefresh(t,root);const fullAgain=read();
        // Mesmo conflito real, aviso muda só conforme a ocupação física.
        delete window._bracketCourtReleaseCache[t.id].released.occupied;
        window._bracketOperationsRefresh(t,root);const fullWithPlayer=read();
        const fullPlayerHtml=window.renderMatchCard(target,true,t.id,2);
        window._bracketCourtReleaseCache[t.id].released['holder-2']=new Date().toISOString();
        window._bracketOperationsRefresh(t,root);const freedWithPlayer=read();
        const zeroCourts=_matchCourtsFull({...t,courtNames:[],courtCount:0},holders,target);
        t.matches=t.matches.filter(m=>!holders.includes(m));
        window._bracketCourtReleaseCache[t.id].released.occupied=new Date().toISOString();
        focusFull.blur();window._bracketOperationsRefresh(t,root);
        delete t.checkedIn.d;window._bracketOperationsRefresh(t,root);
        const awaitingPresence=read();
        await window._confirmMatchCourtCall(find().querySelector('.sp-match-confirm'),t.id,target.id);
        return {initial,released,focusedBlocked,focusedReleased,sameSelect,blockedCalls,calls,full,fullAgain,freedWithoutPlayer,fullWithPlayer,freedWithPlayer,awaitingPresence,zeroCourts,initialFullHtml,fullPlayerHtml};
      });
      assert.equal(conflicts.initial.border,'rgb(239, 68, 68)','vermelho prevalece sobre dourado do próximo jogo');
      assert(conflicts.initial.striped, 'atleta ocupado recebe o zebrado na linha de operações: ' + JSON.stringify(conflicts.initial));
      assert(conflicts.initial.disabled && conflicts.initial.selectDisabled);
      assert.equal(conflicts.initial.warning,'Atleta em quadra');
      assert.equal(conflicts.blockedCalls,0,'chamada forçada é recusada antes da CF');
      for (const state of [conflicts.released,conflicts.focusedReleased]) {
        assert.equal(state.border,'rgb(251, 191, 36)','liberado volta automaticamente ao dourado');
        assert(!state.striped, 'jogo liberado perde o zebrado sem recarregar');
        assert(!state.disabled && !state.selectDisabled,JSON.stringify(state));
        assert.notEqual(state.warning,'Atleta em quadra');
      }
      assert.equal(conflicts.focusedBlocked.border,'rgb(239, 68, 68)');
      assert.equal(conflicts.focusedBlocked.court,'Quadra 3','ocupação nova preserva escolha pendente de quadra livre');
      assert(conflicts.focusedBlocked.disabled && conflicts.sameSelect,'sincroniza sem recriar seletor focado');
      assert.equal(conflicts.calls,1,'após liberação a chamada pode chegar ao servidor');
      for(const state of [conflicts.full,conflicts.fullAgain]) {
        assert.equal(state.border,'rgb(239, 68, 68)');assert(state.disabled && !state.selectDisabled,JSON.stringify(state));
        assert(state.striped, 'todas as quadras ocupadas recebem o zebrado');
        assert.equal(state.warning,'Todas as quadras ocupadas');
      }
      assert(conflicts.fullWithPlayer.disabled && conflicts.fullWithPlayer.selectDisabled && conflicts.fullWithPlayer.striped,
        'atleta em outra quadra continua impedindo chamada, mesmo com substituição em quadra ocupada');
      assert(!conflicts.freedWithoutPlayer.disabled && conflicts.freedWithoutPlayer.border!=='rgb(239, 68, 68)');
      assert(!conflicts.freedWithoutPlayer.striped);
      assert(conflicts.freedWithPlayer.disabled && conflicts.freedWithPlayer.warning==='Atleta em quadra' && conflicts.freedWithPlayer.striped,
        'quadra livre mantém o zebrado quando um atleta está ocupado');
      assert(conflicts.awaitingPresence.striped && conflicts.awaitingPresence.presenceWarning && !conflicts.awaitingPresence.disabled,
        'presença incompleta usa zebrado amarelo sem impedir chamada manual');
      assert(!conflicts.zeroCourts,'sem quadras configuradas não inventa lotação');
      for(const html of [conflicts.initialFullHtml,conflicts.fullPlayerHtml])assert.doesNotMatch(html,/class="sp-match-player-busy"/,'render inicial não duplica o motivo');

      await real.addScriptTag({content:source.slice(source.indexOf('window._super8StandingsGroups = function'),source.indexOf('// ── Rei/Rainha da Praia Rendering'))});
      const seriesPosition = await real.evaluate(() => {
        const category='A', matches=[];
        for(let round=1;round<=7;round++) for(let lane=0;lane<2;lane++) matches.push({
          id:'series-'+round+'-'+lane,round,phaseIndex:0,groupIdx:0,isMonarch:true,scheduledGroupLabel:'A',category,
          _gameNum:100+matches.length,scheduledAt:new Date(Date.now()+round*60000).toISOString(),
          p1:lane?'E / F':'A / B',p2:lane?'G / H':'C / D',
          team1:lane?['E','F']:['A','B'],team2:lane?['G','H']:['C','D'],
          team1Uids:lane?['e','f']:['a','b'],team2Uids:lane?['g','h']:['c','d']});
        const t={id:'sb_series_position',creatorUid:'org',format:'Liga',matches,_nJogos:14,
          courtNames:['Quadra 1','Quadra 2'],phases:[{kind:'classification',classification:{partnerRotation:'groups',
            rotationCategoryRules:[{category,groupFormation:{mode:'size',value:8}}]}}]};
        window._findTournamentById=()=>t;
        const root=document.querySelector('[data-bracket-tabs-root]');root.setAttribute('data-tournament-id',t.id);
        window._bracketCourtReleaseCache[t.id]={ready:true,revision:0,released:{},postponed:[],postponedReady:[]};
        const read=()=>[...root._bracketOperationsStrip.querySelectorAll('.sp-operations-next .sp-operations-series-position')].map(el=>({text:el.textContent,
          parent:el.parentElement.textContent,inline:Math.abs(el.getBoundingClientRect().top-el.parentElement.getBoundingClientRect().top)<8,color:getComputedStyle(el).color===getComputedStyle(el.parentElement).color,smaller:parseFloat(getComputedStyle(el).fontSize)<parseFloat(getComputedStyle(el.parentElement).fontSize)}));
        window._bracketOperationsRefresh(t,root);const first=read();
        const original=window.renderMatchCard(matches[0],false,t.id,100);
        matches.filter(m=>m.round===1).forEach(m=>{m.winner=m.p1;m.resultAt=new Date().toISOString();});
        window._bracketOperationsRefresh(t,root);const second=read();
        const activeHtml=window._bracketOperationsReplica(matches[2],t,{active:true},'Em quadra','',root,matches,'counter-active');
        const pendingHtml=window._bracketOperationsReplica(matches[2],t,{pending:true},'Pendentes','',root,matches,'counter-pending');
        const tie=window._bracketOperationsReplica({...matches[2],isTieBreak:true,tieSeries:[]},t,{readOnly:true},'Próximo','',root,matches,'counter-tie');
        return {first,second,activeHtml,pendingHtml,originalHasCounter:original.includes('sp-operations-series-position'),tieHasCounter:tie.includes('sp-operations-series-position')};
      });
      assert(seriesPosition.first.length,JSON.stringify(seriesPosition));
      assert.equal(seriesPosition.first[0].text,'(1/7)');
      assert.match(seriesPosition.first[0].parent,/100/);
      assert(seriesPosition.first[0].inline,'contador fica na mesma linha do número do jogo');
      assert.equal(seriesPosition.second[0].text,'(2/7)');
      assert(seriesPosition.second[0].inline && seriesPosition.second[0].color && seriesPosition.second[0].smaller,'contador na mesma linha, mesma cor e fonte menor');
      for(const html of [seriesPosition.activeHtml,seriesPosition.pendingHtml]) assert.match(html,/sp-operations-series-position[^>]*>\(2\/7\)/,'ativos e pendentes mostram rodada');
      assert(!seriesPosition.originalHasCounter && !seriesPosition.tieHasCounter,'sem duplicar contador no card original nem no desempate');
      const storeSource=fs.readFileSync('js/store.js','utf8');
      await real.addScriptTag({content:storeSource.match(/window\._tournamentDetailSig = function[\s\S]*?\n};/)[0]});
      await real.addScriptTag({content:storeSource.match(/window\._tournamentDetailSigWithoutCourt = function[\s\S]*?\n};/)[0]});
      await real.addScriptTag({content:storeSource.match(/window\._stampTournamentDetailSig = function[\s\S]*?\n};/)[0]});
      await real.addScriptTag({content:storeSource.match(/window\._softRefreshView = function[\s\S]*?\n};/)[0]});
      const steady=await real.evaluate(async()=>{
        const t=window._findTournamentById();Object.assign(t,{callTime:5,warmupTime:5,gameDuration:25});window.__currentT=t;
        window._findTournamentById=()=>window.__currentT;
        window.AppStore.tournaments=[t];window.AppStore.publicDiscovery=[];
        location.hash='#tournaments/'+t.id;
        window._stampTournamentDetailSig(t);
        window._suppressSoftRefresh=false;window._lastSoftRefresh=0;
        window.__routes=0;window.initRouter=()=>window.__routes++;
        const root=document.querySelector('[data-bracket-tabs-root]');window._bracketOperationsRefresh(t,root);
        const fresh=()=>window.__currentT;
        const echo=patch=>{
          window.__currentT=JSON.parse(JSON.stringify(fresh()));
          Object.assign(window.__currentT.matches.find(m=>m.id===patch.id),patch);
          window.AppStore.tournaments=[fresh()];window._softRefreshView();
        };
        let call=0, delayed=[];
        window._callCF=async(_name,p)=>{
          const base=new Date(Date.now()-(p.clockAction?(++call)*5*60000:0)).toISOString();
          const patch=p.clockAction?{id:p.matchId,courtClockBaseAt:base}:{id:p.matchId,court:p.court,courtCalledAt:base};
          if(call%2===0)echo(patch); else delayed.push(()=>echo(patch));
          await new Promise(r=>setTimeout(r,40));
          return {data:{ok:true,...patch}};
        };
        const strip=root._bracketOperationsStrip;
        const spacer=document.createElement('div');spacer.style.height='600px';document.body.prepend(spacer);
        const tail=document.createElement('div');tail.style.height='1800px';document.body.append(tail);
        window.scrollTo(0,120);await new Promise(r=>requestAnimationFrame(r));
        const frames=[];let track=true;
        const positions=()=>({y:scrollY,left:strip.querySelector('.sp-operations-court-track').scrollLeft,next:strip.querySelector('.sp-operations-next-scroll').scrollTop});
        const tick=()=>{if(track){frames.push(positions());requestAnimationFrame(tick);}};tick();
        const button=strip.querySelector('.sp-operations-next .sp-match-confirm');
        const id=button.closest('[data-operations-match]').getAttribute('data-operations-match');
        await window._confirmMatchCourtCall(button,t.id,id);
        delayed.splice(0).forEach(fn=>fn());
        // Os ecos anteriores e posteriores à resposta deixam o mesmo DOM montado.
        for(let i=0;i<2;i++){
          const active=strip.querySelector('[data-operations-match="'+id+'"]');
          const next=active.querySelector('.sp-match-clock-next');
          if(!next)throw new Error('relógio sem botão de avanço');
          const select=active.querySelector('select');if(select)select.focus({preventScroll:true});
          await window._adjustMatchCourtClock(next,t.id,id,'next');
          delayed.splice(0).forEach(fn=>fn());
        }
        await new Promise(r=>setTimeout(r,120));track=false;
        const stable=frames.every(f=>f.y===frames[0].y&&f.left===frames[0].left&&f.next===frames[0].next);
        const routed=window.__routes;
        // Sem eco a autorização não bloqueia uma alteração remota relevante.
        const next=strip.querySelector('[data-operations-match="'+id+'"] .sp-match-clock-action');
        window._callCF=async()=>({data:{ok:true,courtClockBaseAt:new Date(Date.now()-300000).toISOString()}});
        await window._adjustMatchCourtClock(next,t.id,id,'restart');
        const noEchoHeld=!!window._courtOperationEcho;
        document.activeElement.blur();
        window._courtOperationEcho=null;
        const routesBeforeRemoteCourt=window.__routes;
        const yBeforeRemoteCourt=scrollY;
        echo({id,courtClockBaseAt:new Date(Date.now()-600000).toISOString()});
        const remoteCourtStable=window.__routes===routesBeforeRemoteCourt && scrollY===yBeforeRemoteCourt &&
          !!strip.querySelector('[data-operations-match="'+id+'"]');
        echo({id,scoreP1:7,resultAt:new Date().toISOString()});
        await new Promise(r=>setTimeout(r,850));
        return {stable,routed,y:frames[0].y,positions:frames.filter((f,i,a)=>!i||JSON.stringify(f)!==JSON.stringify(a[i-1])),frames:frames.length,noEchoHeld,remoteCourtStable,remoteRoutes:window.__routes,guard:window._courtOperationEcho};
      });
      assert(steady.stable && steady.y===120 && steady.frames>3,JSON.stringify(steady));
      assert.equal(steady.routed,0,'OK e dois avanços não remontam o detalhe por eco do servidor');
      assert(steady.remoteCourtStable,'mudança de quadra ou relógio em outra tela não remonta o detalhe nem move o scroll');
      assert(steady.noEchoHeld && !steady.guard && steady.remoteRoutes>0,'sem eco pendente não esconde resultado remoto');
      const synchronous=await real.evaluate(async()=>{
        const t={id:'sb_court_sync_failure',creatorUid:'org',format:'Liga',scoring:{type:'simple'},callTime:5,warmupTime:5,gameDuration:25,
          courtNames:['Quadra 1','Quadra 2'],matches:[{id:'sync',_gameNum:1,p1:'Ana / Bia',p2:'Cris / Dani',scheduledAt:new Date().toISOString()}]};
        window.__currentT=t;window._findTournamentById=()=>t;window.AppStore.tournaments=[t];
        location.hash='#tournaments/'+t.id;
        window._tdetailSig=window._tournamentDetailSig(t);window.__routes=0;
        const root=document.querySelector('[data-bracket-tabs-root]');root.setAttribute('data-tournament-id',t.id);
        window._bracketCourtReleaseCache[t.id]={ready:true,revision:0,released:{},postponed:[],postponedReady:[]};
        window._bracketOperationsRefresh(t,root);
        const pendingDuring=[];
        window._callCF=()=>{pendingDuring.push(window._courtOperationEcho && window._courtOperationEcho.pending);throw new Error('falha síncrona fictícia');};
        const confirm=root._bracketOperationsStrip.querySelector('.sp-match-confirm');
        await window._confirmMatchCourtCall(confirm,t.id,'sync');
        const confirmCleared=!window._courtOperationEcho && !_matchCourtEdits.get(_matchCourtKey(t.id,'sync')) && !confirm.disabled;
        Object.assign(t.matches[0],{court:'Quadra 1',courtCalledAt:new Date().toISOString()});
        window._tdetailSig=window._tournamentDetailSig(t);window._bracketOperationsRefresh(t,root);
        const clock=root._bracketOperationsStrip.querySelector('.sp-match-clock-next');
        await window._adjustMatchCourtClock(clock,t.id,'sync','next');
        const clockCleared=!window._courtOperationEcho&&!clock.disabled;
        delete t.matches[0].courtCalledAt;window._tdetailSig=window._tournamentDetailSig(t);window._bracketOperationsRefresh(t,root);
        const prepare=root._bracketOperationsStrip.querySelector('.sp-operations-next .sp-match-confirm');
        let setterPending=0,preparationRejected=false;
        Object.defineProperty(prepare,'disabled',{configurable:true,get:()=>false,set:()=>{setterPending=window._courtOperationEcho&&window._courtOperationEcho.pending;throw new Error('preparo fictício do botão');}});
        try {await window._confirmMatchCourtCall(prepare,t.id,'sync').catch(()=>{preparationRejected=true;});}
        finally {delete prepare.disabled;}
        const preparationCleared=!window._courtOperationEcho&&!_matchCourtEdits.get(_matchCourtKey(t.id,'sync'));
        const prior={requested:'Quadra 2',persisted:'Quadra 1',pending:Promise.resolve()};
        _matchCourtEdits.set(_matchCourtKey(t.id,'sync'),prior);
        Object.defineProperty(prepare,'disabled',{configurable:true,get:()=>false,set:()=>{throw new Error('preparo com seleção pendente');}});
        let previousSelectionPreserved=false;
        try {
          await window._confirmMatchCourtCall(prepare,t.id,'sync').catch(()=>{});
          previousSelectionPreserved=_matchCourtEdits.get(_matchCourtKey(t.id,'sync'))===prior&&prior.requested==='Quadra 2'&&!prior.calling&&!window._courtOperationEcho;
        } finally {delete prepare.disabled;_matchCourtEdits.delete(_matchCourtKey(t.id,'sync'));}
        return {previousSelectionPreserved,pendingDuring,confirmCleared,clockCleared,setterPending,preparationRejected,preparationCleared,routes:window.__routes};
      });
      assert.deepEqual(synchronous.pendingDuring,[1,1],'erro síncrono acontece com guard real ativo nas duas portas');
      assert(synchronous.confirmCleared&&synchronous.clockCleared,'erro síncrono libera contador, edit e botões');
      assert(synchronous.setterPending===1&&synchronous.preparationRejected&&synchronous.preparationCleared,'preparo síncrono também libera guard e Map sem enviar CF');
      assert(synchronous.previousSelectionPreserved,'falha de preparo preserva a seleção pendente anterior');
      assert.equal(synchronous.routes,0,'erro não remonta o detalhe');
      await real.addScriptTag({path:'js/domain/group-alternation.js'});
      await real.addStyleTag({path:'css/components.css'});await real.addStyleTag({path:'css/bracket.css'});
      const gradeQueue=await real.evaluate(async()=>{
        document.body.innerHTML='<main id="view-container"><section id="tourn-grid-container"></section><nav data-bracket-tabs-root="1" data-tournament-id="sb_grade"></nav></main>';
        const rows=[['A','B',1,1,[1,2]],['B','B',2,2,[1,2]],['C','C',1,1,[3,4]],['D','C',2,1,[5,6]],['E','C',3,2,[3,4]],['F','C',4,2,[5,6]]].map(([label,category,groupNumber,entry,courts])=>({label,category,groupNumber,entry,courts,phaseIndex:0}));
        const t={id:'sb_grade',creatorUid:'org',format:'Fase de Grupos + Eliminatórias',scoring:{type:'simple'},courtCount:6,courtNames:Array.from({length:6},(_,i)=>'Quadra '+(i+1)),currentPhaseIndex:0,
          phases:[{kind:'classification',classification:{partnerRotation:'groups',rotationCategoryRules:['B','C'].map(category=>({category,groupFormation:{mode:'size',value:8},groupAlternation:true}))}}],scheduleWindow:{interleavedPlan:{schema:2,groupAssignments:rows}},matches:[]};
        for(const g of rows)for(let round=1;round<=3;round++)for(let lane=0;lane<2;lane++){
          const people=(round===1?[0,1,2,3,4,5,6,7]:[0,4,1,5,2,6,3,7]).slice(lane*4,lane*4+4).map(i=>g.label+' player '+i);
          t.matches.push({id:g.label+'-'+round+'-'+lane,isMonarch:true,phaseIndex:0,category:g.category,groupIdx:g.groupNumber-1,round,scheduledGroupLabel:g.label,
            scheduledAt:new Date(Date.parse('2026-11-26T12:00:00Z')+((round-1)*2+g.entry-1)*35*60000).toISOString(),
            scheduledGameNumber:(round-1)*12+(g.entry-1)*6+rows.filter(r=>r.entry===g.entry).indexOf(g)*2+lane+1,
            scheduledCourt:t.courtNames[g.courts[lane]-1],p1:people.slice(0,2).join(' / '),p2:people.slice(2).join(' / '),team1Uids:people.slice(0,2),team2Uids:people.slice(2)});
        }
        t._nJogos=t.matches.length;window._findTournamentById=()=>t;window._collectAllMatches=x=>x.matches;
        window.AppStore={currentUser:{uid:'org'},tournaments:[t],publicDiscovery:[]};
        window._souOrganizador=window._isUserAuthority=window._isUserOrgOrCoHost=()=>true;
        window._isConcentratedTournament=()=>true;window._scoringUsesSets=()=>false;window._bracketIsPendingMatch=()=>false;
        window._matchSetPlan=()=>({multi:false,columns:[]});window._softRefreshView=()=>{};window.showNotification=()=>{};
        location.hash='#tournaments/'+t.id;window._courtOperationEcho=null;window._spOperationsNextScrollByTournament={};
        const cache={ready:true,revision:0,released:{},postponed:[],postponedReady:[],lastReleasedByCourt:{}};
        window._bracketCourtReleaseCache={[t.id]:cache};
        const root=document.querySelector('[data-bracket-tabs-root]'),m=id=>t.matches.find(g=>g.id===id);
        const ticks=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const read=()=>{const list=root._bracketOperationsStrip.querySelector('.sp-operations-next-scroll');return{head:list.querySelector('[data-operations-base-match]').getAttribute('data-operations-base-match'),top:list.scrollTop};};
        const refresh=async()=>{_bracketOperationsRefresh(t,root);await ticks();return read();};
        const release=id=>{cache.released[id]='2026-11-26T12:12:00Z';cache.lastReleasedByCourt[m(id).court]={releasedAt:'2026-11-26T12:12:00Z'};};
        for(const game of t.matches.filter(g=>g.scheduledGameNumber<=6))Object.assign(game,{court:game.scheduledCourt,courtCalledAt:'2026-11-26T12:00:00Z'});
        const states=[await refresh(),await refresh()];let calls=0;
        window._callCF=async(name,p)=>{if(name!=='assignMatchCourt')throw Error('unexpected '+name);calls++;return{data:{ok:true,courtCalledAt:'2026-11-26T12:13:00Z'}};};
        const confirm=async(id,court)=>{const card=root._bracketOperationsStrip.querySelector('[data-operations-base-match="'+id+'"]');const select=card.querySelector('select'),button=card.querySelector('.sp-match-confirm');
          if(![...select.options].some(o=>o.value===court))select.add(new Option(court,court));select.value=court;button.disabled=false;
          await _confirmMatchCourtCall(button,t.id,id);return refresh();};
        release('A-1-0');states.push(await refresh());states.push(await confirm('B-1-0','Quadra 1'));
        const allFullCard=root._bracketOperationsStrip.querySelector('.sp-operations-next-scroll [data-operations-base-match]');
        const fullDisabled=allFullCard.querySelector('.sp-match-confirm').disabled;
        const before=calls;await confirm('B-1-1','Quadra 2');const blockedWrites=calls-before;
        release('D-1-0');states.push(await refresh());states.push(await confirm('B-1-1','Quadra 5'));
        release('D-1-1');states.push(await refresh());
        const list=root._bracketOperationsStrip.querySelector('.sp-operations-next-scroll');list.dispatchEvent(new WheelEvent('wheel',{deltaY:130}));list.scrollTop=130;await ticks();const manual=list.scrollTop;
        await refresh();const preserved=Math.abs(read().top-manual)<1;
        root._bracketOperationsStrip.querySelector('.sp-operations-next-scroll').scrollTop=0;await ticks();states.push(await refresh());
        // O sorteio externo usa a grade completa como ordem sugerida: a
        // primeira partida de Professores não salta sobre rodadas anteriores.
        t.externalOfficialDraw={manifestHash:'teste'};
        t.matches.push({id:'prof-47',isMonarch:true,phaseIndex:0,category:'Professores',groupIdx:0,round:1,
          scheduledAt:'2026-11-26T16:30:00Z',scheduledGameNumber:47,scheduledCourt:'Quadra 6',
          p1:'Professor A / Professor B',p2:'Professor C / Professor D',
          team1Uids:['prof-a','prof-b'],team2Uids:['prof-c','prof-d']});
        for(const game of t.matches) { delete game.courtCalledAt; delete game.startedAt; }
        cache.released={};cache.lastReleasedByCourt={};
        await refresh();
        const externalList=root._bracketOperationsStrip.querySelector('.sp-operations-next-scroll');
        const externalIds=[...externalList.querySelectorAll('[data-operations-base-match]')]
          .map(node=>node.getAttribute('data-operations-base-match'));
        const externalReplica=externalList.querySelector('[data-operations-base-match="A-2-0"]');
        externalList.scrollTop=130;await ticks();
        window._bracketFocusOperationsControls(t.id,'instant');
        const external={first:externalIds[0],laterSeries:!!externalReplica,
          professorAfterRounds:externalIds.indexOf('prof-47')>externalIds.indexOf('A-2-0'),
          marked:externalReplica?.getAttribute('data-external-official-draw'),
          resetScroll:externalList.scrollTop};
        return{states,fullDisabled,blockedWrites,calls,preserved,external};
      });
      assert(gradeQueue.states.every(s=>s.top===0),'sem gesto manual, topo precisa permanecer zero: '+JSON.stringify(gradeQueue));
      assert.deepEqual(gradeQueue.states.map(s=>s.head),['B-1-0','B-1-0','B-1-0','B-1-1','B-1-1','E-1-0','E-1-0','E-1-0']);
      assert(gradeQueue.fullDisabled&&gradeQueue.blockedWrites===0,'quadra ocupada bloqueia mesmo chamada forçada');
      assert.equal(gradeQueue.calls,2);assert(gradeQueue.preserved,'posição manual continua preservada');
      assert(gradeQueue.external.first==='A-1-0' && gradeQueue.external.laterSeries &&
        gradeQueue.external.professorAfterRounds && gradeQueue.external.marked==='1' &&
        gradeQueue.external.resetScroll===0,
        'sorteio externo exibe todas as rodadas antes de Professores e o atalho volta ao topo: '+JSON.stringify(gradeQueue.external));
      console.log('✓ AA CC DD → B B → E mantém grade, topo zero e bloqueios reais');
    } finally { await real.close(); }
    const scoringPage = await browser.newPage();
    try {
      await scoringPage.addScriptTag({ content: fs.readFileSync('js/views/bracket-ui.js', 'utf8') });
      const saved = await scoringPage.evaluate(async () => {
        const matches = ['simple', 'best3', 'tiebreak'].map(id => ({ id, p1: 'A', p2: 'B', group: 0 }));
        const tournament = { id: 'sb_scores', matches, scoring: { type: 'simple' } };
        const calls = [];
        window.AppStore = { currentUser: { uid: 'org' },
          commitResultTx: (tid, mid, payload) => { calls.push({ mid, payload }); return Promise.resolve(true); }, logAction: () => {} };
        window._findTournamentById = () => tournament;
        window._findMatch = (t, id) => t.matches.find(match => match.id === id);
        window._effectiveScoring = t => t.scoring;
        window._scoringUsesSets = scoring => scoring.type === 'sets';
        window._matchSetPlan = (scoring, match) => {
          if (match.id !== 'best3') return null;
          const played = match.sets || [];
          const live = { i: played.length, kind: played.length === 2 ? 'stb' : 'set',
            state: 'live', label: played.length === 2 ? 'STB' : String(played.length + 1), points: 10 };
          const columns = played.map((set, i) => ({ i, kind: 'set', state: 'done', set }));
          columns.push(live);
          if (!played.length) columns.push({ i: 1, kind: 'set', state: 'open' });
          return { multi: true, played, setsToWin: 2, tiebreakMargin: 2,
            live, columns };
        };
        window._saveSetsEmAndamento = (_tid, mid, sets, p1, p2) => {
          const match = matches.find(m => m.id === mid);
          match.sets = sets;
          calls.push({ mid, payload: { setsInProgress: true, sets, setsWonP1: p1, setsWonP2: p2 } });
          return Promise.resolve(true);
        };
        window._commitSetsResult = (_tid, mid, sets, p1, p2) => {
          calls.push({ mid, payload: { sets, setsWonP1: p1, setsWonP2: p2 } });
          return Promise.resolve(true);
        };
        window._validateNormalSetScore = () => ({ ok: true });
        window._tbLoserGames = () => 6;
        window._isTiebreakSetScore = (a, b) => Math.min(a, b) === 6 && Math.max(a, b) === 7;
        window._tbMargem = () => 2;
        window._tbPoints = (a, b) => ({ pointsP1: a, pointsP2: b });
        window._resultNeedsApproval = () => false;
        window._checkGroupRoundComplete = () => {};
        window._idMapHas = () => true;
        window._idMapDel = () => {};
        window._propagateMatchUpdate = () => {};
        window._rerenderBracket = () => {};
        window._t = key => key;
        window.showNotification = () => {};
        const field = (key, value, scoped) => '<input ' + (scoped ? 'data-operations-source-input' : 'id') + '="' + key + '" value="' + value + '">';
        const submit = async (id, values) => {
          const op = document.createElement('div');
          const inputs = id === 'best3' && !(matches.find(m => m.id === id).sets || []).length
            ? { ...values, 's1-best3-1': '', 's2-best3-1': '' } : values;
          op.innerHTML = Object.entries(inputs).map(([key, value]) => field(key, value, true)).join('');
          // A chave contém números diferentes: o servidor precisa receber a faixa.
          document.body.innerHTML = Object.keys(values).map(key => field(key, 1, false)).join('');
          await window._saveResultInline(tournament.id, id, op);
        };
        await submit('simple', { 's1-simple': 6, 's2-simple': 3 });
        tournament.scoring = { type: 'sets', setsToWin: 2, gamesPerSet: 6, superTiebreak: true, tiebreakEnabled: true };
        await submit('best3', { 's1-best3': 6, 's2-best3': 4 });
        await submit('best3', { 's1-best3': 4, 's2-best3': 6 });
        await submit('best3', { 's1-best3': 10, 's2-best3': 8 });
        await submit('tiebreak', { 's1-tiebreak': 7, 's2-tiebreak': 6, 'tb1-tiebreak': 7, 'tb2-tiebreak': 5 });
        return calls.map(call => ({ mid: call.mid, payload: call.payload }));
      });
      assert.deepEqual(saved.map(call => call.mid), ['simple', 'best3', 'best3', 'best3', 'tiebreak']);
      assert.deepEqual([saved[0].payload.s1, saved[0].payload.s2], [6, 3]);
      assert.equal(saved[1].payload.setsInProgress, true);
      assert.deepEqual(saved[1].payload.sets.map(set => [set.gamesP1, set.gamesP2]), [[6, 4]]);
      assert.deepEqual(saved[2].payload.sets.map(set => [set.gamesP1, set.gamesP2]), [[6, 4], [4, 6]]);
      assert.deepEqual(saved[3].payload.sets.map(set => [set.gamesP1, set.gamesP2]), [[6, 4], [4, 6], [10, 8]]);
      assert.deepEqual([saved[3].payload.setsWonP1, saved[3].payload.setsWonP2], [2, 1]);
      assert.deepEqual([saved[4].payload.s1, saved[4].payload.s2, saved[4].payload.tbP1, saved[4].payload.tbP2], [7, 6, 7, 5]);
      assert.equal(saved[4].payload.isTiebreakEntry, true);
    } finally { await scoringPage.close(); }
    await page.addStyleTag({ content: '.sp-operations-standings td { height:48px; }' });
    const carousel = await page.evaluate(async () => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      window.AppStore.currentUser = { uid: 'org' };
      const games = [1, 9, 17].map((num, i) => ({ id: 'group-' + num, _gameNum: num,
        isMonarch: true, category: 'Fem Diamante', p1: ['Ana / Bia', 'Ana / Carla', 'Ana / Dora'][i],
        p2: ['Carla / Dora', 'Bia / Dora', 'Bia / Carla'][i],
        scheduledAt: '2026-11-13T11:00:00Z', court: 'Quadra 4' }));
      t.matches = [];
      t.scheduleWindow = { days: [{ day: '2026-11-13', startTime: '08:00', endTime: '21:00' }] };
      t.rounds = [];
      t.phaseRounds = { classificatoria: { rounds: [{ matches: games, monarchGroups: [{
        name: 'R1 Grupo A', category: 'Fem Diamante', players: ['Ana', 'Bia', 'Carla', 'Dora'],
        matchIds: games.map(game => game.id)
      }] }] } };
      t._nJogos = 3;
      t.courtNames = ['Quadra 4'];
      window.groupCalls = [];
      window._confirmMatchCourtCall = (button, tid, mid) => {
        window.groupCalls.push([mid, button.closest('.sp-match-operational').querySelector('select')?.value]);
        return Promise.resolve();
      };
      window._computeMonarchStandings = group => group.players.map((name, i) => ({ name, wins: 3 - i, pointsFor: 6 - i, pointsAgainst: i }));
      window._bracketCourtReleaseCache = { sb_test: { released: {} } };
      root._bracketOperationsNav = {};
      window._bracketOperationsRefresh(t, root);
      const strip = root._bracketOperationsStrip;
      const read = () => ({ title: strip.querySelector('.sp-operations-next .sp-operations-nav-title')?.textContent,
        navStyle: (() => { const nav = strip.querySelector('.sp-operations-next .sp-operations-game-nav');
          const style = getComputedStyle(nav); return { color: style.color, fontSize: style.fontSize, fontWeight: style.fontWeight }; })(),
        match: strip.querySelector('.sp-operations-next [data-operations-match]')?.getAttribute('data-operations-match'),
        postpone: strip.querySelector('.sp-operations-next [data-postpone-next]')?.getAttribute('data-postpone-next'),
        cardHeight: strip.querySelector('.sp-operations-next .sp-match-card')?.getBoundingClientRect().height,
        category: strip.querySelector('.sp-operations-next [data-match-time-status], .sp-operations-next .sp-operations-standings-category')?.textContent.trim(),
        footerBelowTable: (() => { const card = strip.querySelector('.sp-operations-next .sp-operations-standings-card');
          const table = card?.querySelector('.sp-operations-standings-body');
          const footer = card?.querySelector('.sp-operations-standings-footer');
          return !!footer && footer.getBoundingClientRect().top >= table.getBoundingClientRect().bottom - 2; })(),
        categoryAboveStandings: (() => { const card = strip.querySelector('.sp-operations-next .sp-operations-standings-card');
          const status = card?.querySelector('.sp-operations-standings-status');
          const category = card?.querySelector('.sp-operations-standings-category');
          return !!category && !!status && category.getBoundingClientRect().bottom <= status.getBoundingClientRect().top + 1; })(),
        callGameLabel: !!strip.querySelector('.sp-operations-next .sp-operations-standings-call-label'),
        teams: [...strip.querySelectorAll('.sp-operations-next .team span')].map(el => el.textContent),
        canCall: !!strip.querySelector('.sp-operations-next .sp-match-confirm'),
        court: strip.querySelector('.sp-operations-next .sp-match-court select')?.value,
        classification: !!strip.querySelector('.sp-operations-next .sp-operations-standings'),
        players: [...strip.querySelectorAll('.sp-operations-next .sp-operations-standings tbody tr')].map(el => el.textContent) });
      const callCurrent = async () => {
        strip.querySelector('.sp-operations-next .sp-match-confirm')?.click();
        await new Promise(resolve => setTimeout(resolve, 0));
      };
      const states = [read()];
      await callCurrent();
      for (let i = 0; i < 3; i++) {
        strip.querySelector('.sp-operations-next [data-operations-nav="next"]').click();
        states.push(read());
        await callCurrent();
      }
      const standingsCells = strip.querySelectorAll('.sp-operations-next .sp-operations-standings tbody tr:first-child td');
      const standingsInset = {
        left: parseFloat(getComputedStyle(standingsCells[0]).paddingLeft),
        right: parseFloat(getComputedStyle(standingsCells[standingsCells.length - 1]).paddingRight),
        contentLeft: (() => { const card = strip.querySelector('.sp-operations-next .sp-match-card');
          return Math.min(...['.sp-operations-standings-status', '.sp-operations-standings-category', '.sp-operations-standings', '.sp-operations-standings-footer'].map(sel =>
            strip.querySelector('.sp-operations-next ' + sel).getBoundingClientRect().left - card.getBoundingClientRect().left)); })()
      };
      strip.querySelector('.sp-operations-next [data-operations-nav="next"]').click();
      states.push(read());
      strip.querySelector('.sp-operations-next [data-operations-nav="prev"]').click();
      states.push(read());
      strip.querySelector('.sp-operations-next [data-operations-nav="prev"]').click();
      window._bracketOperationsRefresh(t, root);
      const survivesRefresh = read().title === 'JOGO 17 (3/3)';
      strip.querySelector('.sp-operations-next [data-operations-action="live"]').click();
      const liveMatch = window.live?.[1];
      const arrows = [...strip.querySelectorAll('.sp-operations-next .sp-operations-nav-arrow')].map(el => ({
        label: el.getAttribute('aria-label'),
        triangular: el.querySelector('svg polygon')?.getAttribute('points').trim().split(/\s+/).length === 3,
        width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height }));
      t.scheduleWindow.days.push({ day: '2026-11-14', startTime: '08:00', endTime: '21:00' });
      window._bracketOperationsRefresh(t, root);
      const multiDayHasNav = !!strip.querySelector('.sp-operations-next [data-operations-nav]');
      t.scheduleWindow.days.pop();
      t.phaseRounds.classificatoria.rounds[0].monarchGroups[0].matchIds = games.slice(0, 2).map(game => game.id);
      window._bracketOperationsRefresh(t, root);
      const incompleteHasNav = !!strip.querySelector('.sp-operations-next [data-operations-nav]');
      const other = [1, 2, 3].map(n => ({ id: n, isMonarch: true, p1: 'Outro A', p2: 'Outro B' }));
      const grouped = { ...t, rounds: [{ monarchGroups: [
        { name: 'Grupo A1', matchIds: [1, '2', 3] },
        { name: 'Grupo B1', matchIds: games.map(game => game.id) }
      ] }] };
      const numeric = _bracketOperationsGroup(grouped, other[0], [...other, ...games]);
      const distinct = _bracketOperationsGroup(grouped, games[0], [...other, ...games]);
      const missing = _bracketOperationsGroup({ ...grouped, rounds: [{ monarchGroups: [{ matchIds: [1, 2, 99] }] }] }, other[0], other);
      const tieBreak = _bracketOperationsGroup(grouped, other[0], [{ ...other[0], isTieBreak: true }, ...other.slice(1), ...games]);
      const nonMonarch = _bracketOperationsGroup(grouped, other[0], [{ ...other[0], isMonarch: false }, ...other.slice(1), ...games]);
      const refs = _bracketOperationsGroup({ ...grouped, rounds: [{ monarchGroups: [{ matches: other.map(m => ({ id: m.id })) }] }] }, other[0], other);
      const stale = other.map(m => ({ ...m, scoreP1: 0 }));
      const fresh = other.map(m => ({ ...m, scoreP1: 6 }));
      const roundCanonical = _bracketOperationsGroup({ ...grouped, matches: stale,
        rounds: [{ matches: fresh, monarchGroups: [{ name: 'Grupo A1', matchIds: [1, 2, 3] }] }] }, stale[0], [...stale, ...fresh]);
      const liveCourtMatch = { ...games[0], court: 'Quadra 6', courtCalledAt: '2026-11-13T11:00:00Z' };
      const staleCourtMatches = games.map(game => ({ ...game, court: 'Quadra 1' }));
      const liveCourtTournament = { ...t, courtNames: ['Quadra 1', 'Quadra 6'], matches: [liveCourtMatch, ...games.slice(1)],
        phaseRounds: { classificatoria: { rounds: [{ matches: staleCourtMatches, monarchGroups: [{
          name: 'R1 Grupo A', matchIds: games.map(game => game.id)
        }] }] } } };
      root._bracketOperationsNav = {};
      const liveCourtHtml = _bracketOperationsReplica(liveCourtMatch, liveCourtTournament,
        { canCall:true, active:true }, 'Quadra 6', '', root, liveCourtTournament.matches, 'court:' + liveCourtMatch.id);
      const liveCourtTemplate = document.createElement('template');
      liveCourtTemplate.innerHTML = liveCourtHtml;
      const activeCourtValue = liveCourtTemplate.content.querySelector('[data-active-court-change]')?.value;
      const activeCourtMatchId = liveCourtTemplate.content.querySelector('[data-operations-match]')?.getAttribute('data-operations-match');
      const onlyRounds = _bracketOperationsGroup({ ...grouped, matches: [],
        rounds: [{ matches: other, monarchGroups: [{ name: 'Grupo A1', matchIds: [1, 2, 3] }] }] }, other[0], other);
      const extra = _bracketOperationsGroup({ ...grouped, rounds: [{ monarchGroups: [{ matches: [...other, { id: 4, isTieBreak: true }] }] }] }, other[0], [...other, { id: 4, isTieBreak: true }]);
      // Shape real do CAMIS: 3 categorias reutilizam monarchGroup=0; não há
      // rounds/phaseRounds nem documentos de grupo no torneio carregado.
      const camis = ['Fem Diamante', 'Fem Ouro', 'Fem Prata'].flatMap((category, ci) =>
        [0, 1, 2].map((slot, i) => ({
          id: 'match-rr-r1-g0-' + slot + '-' + category.replace(/ /g, '_') + '-1794172435574',
          isMonarch: true, monarchGroup: 0, round: 1, phaseIndex: 0,
          category, groupName: 'R1 Grupo A', _gameNum: ci * 24 + i + 1,
          team1: ['A', 'B'], team2: ['C', 'D'],
          scheduledAt: new Date(Date.UTC(2026, 10, 13, 11, i * 20)).toISOString(),
          p1: 'A / B', p2: 'C / D'
        })));
      const camisTournament = { ...t, matches: camis, rounds: [], phaseRounds: {} };
      const seriesProbe = { ...camisTournament, matches: camis.slice(0, 3).map(game => ({ ...game })) };
      const seriesIds = seriesProbe.matches.map(game => game.id);
      const seriesState = () => {
        const selected = window._bracketOperationsSelect(seriesProbe);
        return { active: selected.active.map(game => game.id), pending: selected.pending.map(game => game.id) };
      };
      seriesProbe.matches[0].court = 'Quadra 4';
      seriesProbe.matches[0].courtCalledAt = '2026-11-13T11:00:00Z';
      window._bracketCourtReleaseCache = { sb_test: { released: { [seriesIds[0]]: '2026-11-13T11:20:00Z' } } };
      seriesProbe.matches[1].court = 'Quadra 4';
      seriesProbe.matches[1].courtCalledAt = '2026-11-13T11:20:00Z';
      const seriesAfterFirst = seriesState();
      root._bracketOperationsNav = {};
      const originalFindTournament = window._findTournamentById;
      window._findTournamentById = () => seriesProbe;
      window._bracketOperationsRefresh(seriesProbe, root);
      const seriesCourt = strip.querySelector('.sp-operations-court-slot--active');
      const seriesVisibleGame = seriesCourt?.querySelector('[data-operations-match]')?.getAttribute('data-operations-match');
      seriesCourt?.querySelector('[data-operations-nav="prev"]')?.click();
      await new Promise(resolve => setTimeout(resolve, 0));
      const seriesPreviousGame = strip.querySelector('.sp-operations-court-slot--active [data-operations-match]')?.getAttribute('data-operations-match');
      const navigatedCourtActionsAbsent = !strip.querySelector('.sp-operations-court-slot--active [data-operations-action="block"], .sp-operations-court-slot--active [data-series-match-id], .sp-operations-court-slot--active [data-active-court-change]');
      const uniqueIds = ![...strip.querySelectorAll('[id]')].some((node, i, nodes) =>
        nodes.findIndex(other => other.id === node.id) !== i);
      seriesProbe.matches[2].court = 'Quadra 4';
      seriesProbe.matches[2].courtCalledAt = '2026-11-13T11:40:00Z';
      window._bracketCourtReleaseCache.sb_test.ready = true;
      window._bracketCourtReleaseCache.sb_test.capabilityReady = true;
      window._bracketOperationsRefresh(seriesProbe, root);
      const oneCardPerCourt = strip.querySelectorAll('.sp-operations-court-slot--active [data-operations-match]').length;
      const individualPending = !strip.querySelector('.sp-operations-pending [data-operations-nav]');
      root._bracketOperationsNav = {};
      window._bracketOperationsRefresh(seriesProbe, root);
      const enabledBlock = !strip.querySelector('[data-operations-end-mode="block"]')?.disabled;
      window._bracketCourtReleaseCache.sb_test.released[seriesIds[1]] = '2026-11-13T11:40:00Z';
      seriesProbe.matches[2].court = 'Quadra 4';
      seriesProbe.matches[2].courtCalledAt = '2026-11-13T11:40:00Z';
      const seriesAfterSecond = seriesState();
      window._bracketCourtReleaseCache.sb_test.released[seriesIds[2]] = '2026-11-13T12:00:00Z';
      const seriesAfterThird = seriesState();
      window._findTournamentById = originalFindTournament;
      window._bracketCourtReleaseCache = { sb_test: { released: {} } };
      root._bracketOperationsNav = {};
      window._bracketOperationsRefresh(t, root);
      window._currentBracketTournament = camisTournament;
      const camisGroup = _bracketOperationsGroup(camisTournament, camis[0], camis);
      const camisOther = _bracketOperationsGroup(camisTournament, camis[3], camis);
      const camisPrata = _bracketOperationsGroup(camisTournament, camis[6], camis);
      const nextRound = camis.slice(0, 3).map((game, i) => ({ ...game,
        id: 'match-rr-r2-g0-' + i + '-Fem_Diamante-1794172435574', round: 2, groupName: 'R2 Grupo A' }));
      const acrossRounds = { ...camisTournament, matches: [...camis, ...nextRound] };
      window._currentBracketTournament = acrossRounds;
      const nextRoundLabel = _bracketOperationsGroup(acrossRounds, nextRound[0], acrossRounds.matches)?.name;
      const sixGames = { ...camisTournament, matches: [...camis, ...camis.slice(0, 3).map((game, i) => ({
        ...game, id: 'extra-' + i
      }))] };
      window._currentBracketTournament = sixGames;
      const sixGamesHaveNav = !!_bracketOperationsGroup(sixGames, camis[0], sixGames.matches);
      const idCategories = { ...camisTournament,
        categoryDefinitions: [{ id: 'diamante', label: 'Fem Diamante' }, { id: 'ouro', label: 'Fem Ouro' }, { id: 'prata', label: 'Fem Prata' }],
        matches: camis.map(game => ({ ...game, category: ({ 'Fem Diamante': 'diamante', 'Fem Ouro': 'ouro', 'Fem Prata': 'prata' })[game.category] })) };
      window._currentBracketTournament = idCategories;
      const idLabel = _bracketOperationsGroup(idCategories, idCategories.matches[3], idCategories.matches)?.name;
      window._currentBracketTournament = camisTournament;
      document.documentElement.style.fontSize = '20px';
      const simpleRender = window.renderMatchCard;
      window.renderMatchCard = function (game, canEnter, tid, num, compact, pending, options) {
        const template = document.createElement('template');
        template.innerHTML = simpleRender(game, canEnter, tid, num, compact, pending, options);
        const card = template.content.firstElementChild;
        if (game.isMonarch) card.querySelector('.sp-mc-head').innerHTML =
          '<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;min-width:0;">' +
          '<div style="display:flex;align-items:center;gap:7px;min-width:0;flex-wrap:wrap;">' +
          '<span style="font-size:.7rem;font-weight:700;">JOGO ' + num + '</span></div>' +
          '<span data-match-time-status><span style="font-size:.62rem;font-weight:700;color:var(--sp-c-7dd3fc,#7dd3fc);line-height:1.2;white-space:nowrap;">Fem Diamante</span></span></div>' +
          '<div class="btn-row sp-mc-acts"><button class="btn btn-danger btn-micro" style="height:auto;min-height:42px;">Aplicar<br>W.O.</button>' +
          '<button class="btn btn-live btn-micro" style="min-height:42px;">📡 Ao Vivo</button></div>';
        return card.outerHTML;
      };
      t.matches = camis;
      t.rounds = [];
      t.phaseRounds = {};
      t._nJogos = camis.length;
      root._bracketOperationsNav = {};
      window._bracketOperationsRefresh(t, root);
      const camisUi = {
        title: strip.querySelector('.sp-operations-next .sp-operations-nav-title')?.textContent,
        arrows: strip.querySelectorAll('.sp-operations-next .sp-operations-replica:first-child .sp-operations-nav-arrow').length
      };
      const gameTitle = strip.querySelector('.sp-operations-next .sp-operations-nav-title');
      const previousArrow = strip.querySelector('.sp-operations-next [data-operations-nav="prev"]');
      const previousGlyph = strip.querySelector('.sp-operations-next [data-operations-nav="prev"] > svg');
      const nextGlyph = strip.querySelector('.sp-operations-next [data-operations-nav="next"] > svg');
      const category = strip.querySelector('.sp-operations-next [data-match-time-status]');
      camisUi.categoryText = category.textContent.trim();
      const groupCode = category.querySelector('.sp-operations-group-label');
      camisUi.groupTypographyMatches = !!groupCode && groupCode.textContent.includes('Grupo ') &&
        parseInt(getComputedStyle(groupCode).fontWeight, 10) >= 700;
      camisUi.categoryOnlyOnce = category.querySelectorAll('.sp-operations-group-label').length === 1 &&
        !category.querySelector('.sp-operations-category-label') &&
        category.textContent.trim() === groupCode.textContent.trim();
      camisUi.groupOnOneLine = groupCode.getClientRects().length === 1 &&
        groupCode.getBoundingClientRect().height <= parseFloat(getComputedStyle(groupCode).fontSize) * 1.6;
      const actionButtons = [...strip.querySelectorAll('.sp-operations-next .sp-operations-replica:first-child .sp-mc-acts button')];
      camisUi.fontSize = parseFloat(getComputedStyle(gameTitle).fontSize);
      camisUi.arrowGap = {
        left: gameTitle.getBoundingClientRect().left - previousGlyph.getBoundingClientRect().right,
        right: nextGlyph.getBoundingClientRect().left - gameTitle.getBoundingClientRect().right
      };
      camisUi.categoryAtLeft = category.getBoundingClientRect().right <= actionButtons[0].getBoundingClientRect().left + 2;
      camisUi.categoryBelowTitle = category.getBoundingClientRect().top >= gameTitle.getBoundingClientRect().bottom;
      camisUi.titleTopOffset = gameTitle.getBoundingClientRect().top - actionButtons[0].getBoundingClientRect().top;
      camisUi.categoryBottomOffset = category.getBoundingClientRect().bottom - actionButtons[0].getBoundingClientRect().bottom;
      camisUi.arrowTargetInsideCard = previousArrow.getBoundingClientRect().left >=
        strip.querySelector('.sp-operations-next .sp-match-card').getBoundingClientRect().left + 2;
      camisUi.actionsInHeader = actionButtons.every(button =>
        button.parentElement?.parentElement === category.parentElement &&
        button.getBoundingClientRect().top >= gameTitle.getBoundingClientRect().top);
      camisUi.buttonsOnOneLine = actionButtons.length === 2 &&
        Math.abs(actionButtons[0].getBoundingClientRect().top - actionButtons[1].getBoundingClientRect().top) < 4;
      const operationCard = strip.querySelector('.sp-operations-next .sp-match-card');
      const operationHead = operationCard.querySelector('.sp-mc-head');
      camisUi.bounds = { cardRight: operationCard.getBoundingClientRect().right,
        headRight: operationHead.getBoundingClientRect().right,
        categoryLeft: category.getBoundingClientRect().left, categoryRight: category.getBoundingClientRect().right,
        arrowLeft: previousGlyph.getBoundingClientRect().left,
        titleTop: gameTitle.getBoundingClientRect().top, categoryBottom: category.getBoundingClientRect().bottom,
        buttonTop: actionButtons[0].getBoundingClientRect().top, buttonBottom: actionButtons[0].getBoundingClientRect().bottom,
        firstButtonLeft: actionButtons[0].getBoundingClientRect().left,
        lastButtonRight: actionButtons[1].getBoundingClientRect().right,
        cardPaddingRight: getComputedStyle(operationCard).paddingRight };
      camisUi.metaFitsCard = actionButtons[1].getBoundingClientRect().right <= operationCard.getBoundingClientRect().right - 2 &&
        category.getBoundingClientRect().right <= operationHead.getBoundingClientRect().right + 1;
      camisUi.measuredHeights = [];
      for (let refresh = 0; refresh < 12; refresh++) {
        window._bracketOperationsRefresh(t, root);
        camisUi.measuredHeights.push({ card: strip.querySelector('.sp-operations-next .sp-match-card').getBoundingClientRect().height,
          button: strip.querySelector('.sp-operations-next .sp-mc-acts button').getBoundingClientRect().height });
      }
      strip.querySelector('.sp-operations-next [data-operations-nav="next"]').click();
      camisUi.nextTitle = strip.querySelector('.sp-operations-next .sp-operations-nav-title')?.textContent;
      window._renderCamisFixture = window.renderMatchCard;
      window.renderMatchCard = simpleRender;
      const categoryCounts = [['Fem Diamante', 8], ['Fem Ouro', 16], ['Fem Prata', 12]];
      const fullMatches = categoryCounts.flatMap(([category, count]) =>
        Array.from({ length: count }, (_, groupIndex) => [0, 1, 2].map(slot => ({
          id: category + '-g' + groupIndex + '-j' + slot, category,
          phaseIndex: 0, round: 1, isMonarch: true, monarchGroup: groupIndex,
          groupName: 'R1 Grupo ' + String.fromCharCode(65 + groupIndex),
          team1: ['A', 'B'], team2: ['C', 'D']
        }))).flat());
      const fullTournament = { ...t, matches: fullMatches, _nJogos: 108, rounds: [], phaseRounds: {},
        categoryDefinitions: categoryCounts.map(([label]) => ({ label })) };
      window._currentBracketTournament = fullTournament;
      window._assignGlobalGameNumbers(fullTournament);
      const fullNumbers = fullMatches.map(game => game._gameNum);
      const fullLabels = fullMatches.filter(game => game.id.endsWith('-j0')).map(game =>
        window._bracketMonarchGroupLabel(fullTournament, { name: game.groupName, matches: [game] }));
      return { states, called: window.called, groupCalls: window.groupCalls,
        arrows, survivesRefresh, liveMatch, multiDayHasNav, incompleteHasNav, standingsInset,
        activeCourtValue, activeCourtMatchId,
        groupChecks: { numeric: numeric?.name, distinct: distinct?.name, missing: !!missing,
          tieBreak: !!tieBreak, nonMonarch: !!nonMonarch, refs: refs?.matches.map(m => m.id),
          canonicalScore: roundCanonical?.matches[0].scoreP1, onlyRounds: onlyRounds?.matches.length, extra: !!extra },
        series: { ids: seriesIds, uniqueIds, oneCardPerCourt, individualPending, enabledBlock, navigatedCourtActionsAbsent, first: seriesAfterFirst, second: seriesAfterSecond, third: seriesAfterThird,
          visibleGame: seriesVisibleGame, previousGame: seriesPreviousGame },
        camis: { ids: camisGroup?.matches.map(m => m.id), otherIds: camisOther?.matches.map(m => m.id),
          labels: [camisGroup?.name, camisOther?.name, camisPrata?.name, nextRoundLabel],
          sixGamesHaveNav, idLabel, ui: camisUi },
        fullUniqueness: { games: new Set(fullNumbers).size, min: Math.min(...fullNumbers), max: Math.max(...fullNumbers),
          groups: new Set(fullLabels).size, count: fullLabels.length,
          examples: [fullLabels[0], fullLabels[8], fullLabels[24]] } };
    });
    assert.deepEqual(carousel.states.map(item => item.title), ['JOGO 1 (1/3)', 'JOGO 9 (2/3)', 'JOGO 17 (3/3)', 'Grupo A', 'JOGO 1 (1/3)', 'Grupo A']);
    assert.equal(carousel.series.oneCardPerCourt, 1);
    assert.deepEqual([carousel.activeCourtMatchId, carousel.activeCourtValue], ['group-1', 'Quadra 6'],
      'card em quadra usa a quadra chamada, mesmo com cópia antiga na chave');
    assert(carousel.series.individualPending && carousel.series.enabledBlock && carousel.series.uniqueIds &&
      carousel.series.navigatedCourtActionsAbsent,
      'pendente individual, Bloco disponível no jogo ativo, sem ações na cópia navegada e IDs únicos');
    assert.deepEqual(carousel.series.first, { active: [carousel.series.ids[1]], pending: [carousel.series.ids[0]] },
      'após jogo 1, seu placar fica pendente enquanto jogo 2 ocupa a quadra');
    assert.deepEqual(carousel.series.second, { active: [carousel.series.ids[2]], pending: carousel.series.ids.slice(0, 2) },
      'após jogo 2, ambos os placares ficam pendentes enquanto jogo 3 ocupa a quadra');
    assert.deepEqual(carousel.series.third, { active: [], pending: carousel.series.ids },
      'após jogo 3, os três placares sem resultado ficam pendentes');
    assert.equal(carousel.series.visibleGame, carousel.series.ids[1], 'card da quadra avança para jogo 2');
    assert.equal(carousel.series.previousGame, carousel.series.ids[0], 'seta volta ao jogo 1 para consultar o confronto');
    assert(carousel.states.every(item => JSON.stringify(item.navStyle) === JSON.stringify(carousel.states[3].navStyle)),
      'jogos e classificação compartilham a cor, o peso e o tamanho do título do grupo');
    assert.deepEqual(carousel.states.map(item => item.match), ['group-1', 'group-9', 'group-17', 'group-1', 'group-1', 'group-1']);
    assert.equal(carousel.states[3].category, 'Fem Diamante · A');
    assert(carousel.states[3].footerBelowTable && carousel.states[3].categoryAboveStandings && !carousel.states[3].callGameLabel,
      'a classificação deixa quadra e OK no rodapé, categoria no cabeçalho e nenhum Jogo 1');
    assert(carousel.states.every(item => !item.postpone), 'nenhuma página do bloco ou da classificação exibe Pular jogo');
    assert.deepEqual(carousel.states.slice(0, 3).map(item => item.teams), [
      ['Ana / Bia', 'Carla / Dora'], ['Ana / Carla', 'Bia / Dora'], ['Ana / Dora', 'Bia / Carla']
    ]);
    assert.deepEqual(carousel.groupChecks, { numeric: 'Grupo A1', distinct: 'Grupo B1', missing: false,
      tieBreak: false, nonMonarch: false, refs: [1, 2, 3], canonicalScore: 6, onlyRounds: 3, extra: false });
    assert.deepEqual(carousel.camis.ids.map(id => id.includes('Fem_Diamante')), [true, true, true]);
    assert.deepEqual(carousel.camis.otherIds.map(id => id.includes('Fem_Ouro')), [true, true, true]);
    assert.deepEqual(carousel.camis.labels, ['R1 Grupo A1', 'R1 Grupo A2', 'R1 Grupo A3', 'R2 Grupo A4']);
    assert.equal(carousel.camis.sixGamesHaveNav, false);
    assert.equal(carousel.camis.idLabel, 'R1 Grupo A2');
    assert.equal(carousel.camis.ui.categoryText, 'Fem Diamante · Grupo A1');
    assert(carousel.camis.ui.groupTypographyMatches && carousel.camis.ui.categoryOnlyOnce,
      'categoria e grupo aparecem uma vez, com destaque');
    assert.deepEqual({ title:carousel.camis.ui.title, arrows:carousel.camis.ui.arrows, nextTitle:carousel.camis.ui.nextTitle },
      { title: 'JOGO 1 (1/3)', arrows: 2, nextTitle: 'JOGO 2 (2/3)' });
    assert(Math.max(...carousel.camis.ui.measuredHeights.map(item => item.card)) -
      Math.min(...carousel.camis.ui.measuredHeights.map(item => item.card)) <= 2 &&
      Math.max(...carousel.camis.ui.measuredHeights.map(item => item.button)) <= 44,
      'atualizações repetidas não esticam card ou botões: ' + JSON.stringify(carousel.camis.ui.measuredHeights));
    assert(carousel.camis.ui.fontSize <= 15 && carousel.camis.ui.groupOnOneLine &&
      carousel.camis.ui.categoryAtLeft && carousel.camis.ui.categoryBelowTitle &&
      carousel.camis.ui.arrowTargetInsideCard && carousel.camis.ui.actionsInHeader &&
      carousel.camis.ui.buttonsOnOneLine && carousel.camis.ui.metaFitsCard &&
      carousel.camis.ui.arrowGap.left >= 0 && carousel.camis.ui.arrowGap.left <= 14 &&
      carousel.camis.ui.arrowGap.right >= 6 && carousel.camis.ui.arrowGap.right <= 14 &&
      carousel.camis.ui.titleTopOffset <= 0 && Math.abs(carousel.camis.ui.categoryBottomOffset) <= 2,
      'navegação no topo e categoria/grupo alinhados à base das ações: ' + JSON.stringify(carousel.camis.ui));
    assert(carousel.standingsInset.left >= 4 && carousel.standingsInset.right >= 4 && carousel.standingsInset.contentLeft >= 12,
      'classificação, categoria, tabela e quadra têm respiro nas bordas');
    assert.deepEqual(carousel.fullUniqueness, { games: 108, min: 1, max: 108,
      groups: 36, count: 36, examples: ['R1 Grupo A1', 'R1 Grupo A2', 'R1 Grupo A3'] });
    assert(carousel.states.slice(0, 4).every(item => item.canCall && item.court === 'Quadra 4'),
      'todos os jogos e a classificação oferecem quadra e OK para o jogo exibido ou próximo jogo do grupo: ' +
      JSON.stringify(carousel.states.slice(0, 4)));
    assert(Math.max(...carousel.states.map(item => item.cardHeight)) -
      Math.min(...carousel.states.map(item => item.cardHeight)) <= 2,
      'a classificação e a volta aos jogos mantêm a mesma altura: ' + JSON.stringify(carousel.states));
    assert.deepEqual(carousel.groupCalls, [
      ['group-1', 'Quadra 4'], ['group-9', 'Quadra 4'], ['group-17', 'Quadra 4'], ['group-1', 'Quadra 4']
    ], 'o OK chama o jogo visível; na classificação, o primeiro jogo ainda disponível');
    assert(carousel.states[3].classification && carousel.states[3].players.length === 4);
    assert(carousel.arrows.every(item => item.label && item.triangular && item.width >= 44 && item.height >= 44));
    assert(carousel.survivesRefresh);
    const progress = await page.evaluate(() => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      window._buildProgressInner = (_t, barsOnly) => barsOnly ? '<div data-test-progress="1">42%</div>' : '';
      window._bracketOperationsRefresh(t, root);
      window._bracketOperationsRefresh(t, root);
      const card = document.getElementById('tourn-grid-container');
      return { count: document.querySelectorAll('.sp-operations-progress').length,
        afterCard: card.nextElementSibling === root._bracketOperationsProgress,
        beforeStrip: root._bracketOperationsProgress.nextElementSibling === root._bracketOperationsStrip,
        text: root._bracketOperationsProgress.textContent };
    });
    assert.deepEqual(progress, { count: 1, afterCard: true, beforeStrip: true, text: '42%' },
      'atualizações repetidas mantêm uma só barra de progresso antes das quadras');
    await page.setViewportSize({ width: 320, height: 800 });
    const narrowCall = await page.evaluate(() => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      window._currentBracketTournament = t;
      window.renderMatchCard = window._renderCamisFixture;
      root._bracketOperationsNav = {};
      window._bracketOperationsRefresh(t, root);
      const card = root._bracketOperationsStrip.querySelector('.sp-operations-next .sp-match-card');
      const head = card.querySelector('.sp-mc-head');
      const arrow = head.querySelector('[data-operations-nav="prev"]');
      const gameBounds = { cardWidth: card.clientWidth, cardScroll: card.scrollWidth,
        headWidth: head.clientWidth, headScroll: head.scrollWidth,
        arrowLeft: arrow.getBoundingClientRect().left, cardLeft: card.getBoundingClientRect().left };
      for (let i = 0; i < 3; i++) root._bracketOperationsStrip.querySelector('.sp-operations-next [data-operations-nav="next"]').click();
      const groupCard = root._bracketOperationsStrip.querySelector('.sp-operations-next .sp-operations-standings-card');
      const groupSelect = groupCard.querySelector('.sp-match-court select');
      const groupButton = groupCard.querySelector('.sp-match-confirm');
      return { ...gameBounds,
        groupSelectVisible: !!groupSelect && groupSelect.getBoundingClientRect().bottom <= groupCard.getBoundingClientRect().bottom,
        groupButtonVisible: !!groupButton && groupButton.getBoundingClientRect().bottom <= groupCard.getBoundingClientRect().bottom };
    });
    assert(narrowCall.cardScroll <= narrowCall.cardWidth + 1 && narrowCall.headScroll <= narrowCall.headWidth + 1 &&
      narrowCall.arrowLeft >= narrowCall.cardLeft + 2 && narrowCall.groupSelectVisible && narrowCall.groupButtonVisible,
      'a faixa de chamada não pode cortar os controles em 320px: ' + JSON.stringify(narrowCall));
    assert.equal(carousel.liveMatch, 'group-17');
    assert(carousel.multiDayHasNav && !carousel.incompleteHasNav);
    assert.deepEqual(carousel.called, ['sb_test', 'm1', 'Quadra 5'], 'navegar não pode fazer nova chamada');
    const tieNavigation = await page.evaluate(() => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      const errors = [];
      window.addEventListener('error', event => errors.push(String(event.error || event.message)));
      t.currentPhaseIndex = 0;
      t.phaseTieDecisions = { '0': { 'group-0:1:3': {
        choice: 'play', status: 'pending', baseGameNumber: 3,
        category: 'Fem Diamante', groupName: 'R1 Grupo A',
        matches: [{ id: 'tie-3b', displayGameNumber: '3B',
          p1: { name: 'Ana', key: 'name:Ana' },
          p2: { name: 'Bia', key: 'name:Bia' }, sets: [], winnerKey: null }]
      } } };
      const renderFixture = window.renderMatchCard;
      window.renderMatchCard = function (...args) {
        const template = document.createElement('template');
        template.innerHTML = renderFixture(...args);
        const card = template.content.firstElementChild;
        const head = card && card.querySelector('.sp-mc-head');
        if (head && !head.querySelector('span')) head.insertAdjacentHTML('afterbegin', '<span>JOGO 3B</span>');
        return card ? card.outerHTML : '';
      };
      root._bracketOperationsNav = {};
      window._bracketOperationsRefresh(t, root);
      const titles = [];
      for (let i = 0; i < 6; i++) {
        const next = root._bracketOperationsStrip.querySelector('.sp-operations-next [data-operations-nav="next"]');
        if (!next) break;
        next.click();
        titles.push(root._bracketOperationsStrip.querySelector('.sp-operations-next .sp-operations-nav-title')?.textContent);
      }
      return { errors, titles, next: root._bracketOperationsStrip.querySelector('.sp-operations-next')?.textContent.slice(0, 120),
        selected: window._bracketOperationsSelect(t)?.next?.id,
        tabs: document.querySelectorAll('[data-bracket-tabs-root]').length,
        strip: document.querySelectorAll('[data-bracket-operations-strip]').length };
    });
    assert.deepEqual(tieNavigation.errors, [], 'setas do simples desempate não lançam exceção: ' + JSON.stringify(tieNavigation));
    assert.equal(tieNavigation.titles.length, 6, 'simples desempate navega por jogo e contexto sem travar: ' + JSON.stringify(tieNavigation));
    assert.equal(tieNavigation.tabs, 1, 'abas permanecem montadas após navegar no desempate');
    assert.equal(tieNavigation.strip, 1, 'faixa de operação permanece montada após navegar no desempate');
    const laterCall = await page.evaluate(async () => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      window.AppStore.currentUser = { uid:'org' };
      window._bracketCourtReleaseCache = { sb_test:{ released:{} } };
      t.phaseTieDecisions = {};
      t.matches = [
        { id:'early', _gameNum:1, p1:'Ana / Bia', p2:'Carla / Dora', scheduledAt:'2026-10-22T18:00:00Z', court:'Quadra 5' },
        { id:'later', _gameNum:2, p1:'Eva / Fabi', p2:'Gabi / Helena', scheduledAt:'2026-10-22T18:35:00Z', court:'Quadra 4' },
        { id:'unknown', _gameNum:3, p1:'TBD', p2:'TBD', scheduledAt:'2026-10-22T19:10:00Z', phaseIndex:1, court:'' }
      ];
      t._nJogos = 3;
      window._confirmMatchCourtCall = (button, tid, mid) => {
        window.called = [tid, mid, button.closest('.sp-match-operational').querySelector('select').value];
        t.matches.find(match => match.id === mid).courtCalledAt = '2026-10-22T18:40:00Z';
        window._bracketOperationsRefresh(t, root);
      };
      const originalRender = window.renderMatchCard;
      const renders = [];
      window.renderMatchCard = function (m, canEnter, tid, num, compact, pending, opts) {
        renders.push({ id:m.id, canEnter, readOnly:!!opts?.readOnly });
        return originalRender.apply(this, arguments);
      };
      root._bracketOperationsNav = {};
      window._bracketOperationsRefresh(t, root);
      const strip = root._bracketOperationsStrip;
      const scroller = strip.querySelector('.sp-operations-next-scroll');
      const cards = [...scroller.querySelectorAll(':scope > .sp-operations-replica')];
      const ids = cards.map(card => card.getAttribute('data-operations-base-match'));
      const cardPhases = cards.map(card => ({ id:card.getAttribute('data-operations-base-match'),
        phase:card.querySelector('.sp-operations-availability .sp-operations-stage')?.textContent?.trim() }));
      const bracketRounds = Array.from({ length:6 }, (_, i) => ({ id:'round-' + i, category:'Fem Prata',
        phaseIndex:0, bracket:'main', round:i + 1 }));
      const stageLabels = bracketRounds.map(match => window._bracketOperationsStageLabel(match,
        { phases:[{ kind:'elimination' }] }, bracketRounds));
      scroller.scrollTop = cards[1].offsetTop + 20;
      window._bracketOperationsRefresh(t, root);
      const afterRefresh = strip.querySelector('.sp-operations-next-scroll');
      const scrollPreserved = afterRefresh.scrollTop >= cards[1].offsetTop;
      const cardFits = [...afterRefresh.querySelectorAll(':scope > .sp-operations-replica .sp-match-card')]
        .map(card => ({ scrollHeight:card.scrollHeight, clientHeight:card.clientHeight }));
      const beforeHidden = afterRefresh.scrollTop;
      const beforeHiddenHeight = afterRefresh.clientHeight;
      const laterOffset = (scroller) => scroller.scrollTop -
        scroller.querySelector('[data-operations-base-match="later"]').offsetTop;
      const beforeHiddenOffset = laterOffset(afterRefresh);
      strip.style.display = 'none';
      window._bracketOperationsRefresh(t, root);
      strip.style.display = '';
      const hiddenScrollPreserved = await new Promise(resolve => {
        let frames = 0;
        function check() {
          // Um refresh assíncrono pode recriar o scroller enquanto aguardamos.
          // A posição visível pertence ao nó atual, não ao nó já removido.
          const current = strip.querySelector('.sp-operations-next-scroll');
          if (current && current.isConnected && Math.abs(current.scrollTop - beforeHidden) <= 2) return resolve(true);
          if (++frames >= 60) return resolve(false);
          requestAnimationFrame(check);
        }
        requestAnimationFrame(check);
      });
      const afterHidden = strip.querySelector('.sp-operations-next-scroll');
      const hiddenScroll = { before:beforeHidden, after:afterHidden.scrollTop,
        beforeHeight:beforeHiddenHeight, height:afterHidden.clientHeight,
        beforeOffset:beforeHiddenOffset, offset:laterOffset(afterHidden), connected:afterHidden.isConnected,
        observer:!!strip._spNextScrollRestoreObserver };
      const track = strip.querySelector('.sp-operations-track');
      const measuredHeight = track.style.getPropertyValue('--sp-operations-card-height');
      const hideCards = document.createElement('style');
      hideCards.textContent = '[data-bracket-operations-strip] .sp-operations-replica > .sp-match-card { display:none !important; }';
      document.head.append(hideCards);
      window._bracketOperationsRefresh(t, root);
      const hiddenCardsHeight = strip.querySelector('.sp-operations-track').style.getPropertyValue('--sp-operations-card-height');
      hideCards.remove();
      window._bracketOperationsRefresh(t, root);
      const later = strip.querySelector('.sp-operations-next-scroll [data-operations-base-match="later"]');
      const callButton = later.querySelector('.sp-match-confirm');
      const callDebug = { disabled:callButton.disabled, match:later.getAttribute('data-operations-match'), html:callButton.outerHTML };
      callButton.click();
      const laterCalled = !!t.matches[1].courtCalledAt;
      t.matches[0].p1 = 'TBD';
      window._bracketOperationsRefresh(t, root);
      const noCallable = { fullCard:!!strip.querySelector('.sp-operations-next-scroll > .sp-operations-replica .sp-match-card .team'),
        noEmpty:!strip.querySelector('.sp-operations-next-scroll > .sp-operations-empty') };
      t.phases = [{ name:'Classificatória' }, { name:'Eliminatória' }];
      t.currentPhaseIndex = 0;
      window._isMultiPhase = () => true;
      window._phasesPhaseComplete = () => true;
      window._advanceMultiPhase = id => { window.advancedPhase = id; };
      await new Promise(resolve => setTimeout(resolve, 0));
      window._bracketOperationsRefresh(t, root);
      const advanceButton = strip.querySelector('[data-operations-advance-phase]');
      if (advanceButton) advanceButton.click();
      window.AppStore.currentUser = { uid:'ref' };
      window._bracketOperationsRefresh(t, root);
      const refereeAdvanceHidden = !strip.querySelector('[data-operations-advance-phase]');
      window.AppStore.currentUser = { uid:'org' };
      return { ids, cardPhases, stageLabels, scrollPreserved, hiddenScrollPreserved, hiddenScroll, cardFits, renders, called:window.called,
        callDebug, noCallable, phaseAdvance:advanceButton && advanceButton.textContent.trim(),
        measuredHeight, hiddenCardsHeight, refereeAdvanceHidden, advancedPhase:window.advancedPhase,
        earlyUncalled:!t.matches[0].courtCalledAt, laterCalled };
    });
    assert.deepEqual(laterCall.ids, ['early', 'later', 'unknown']);
    assert(laterCall.cardPhases.every(card => card.phase),
      'cada card seguinte mostra sua fase junto à disponibilidade: ' + JSON.stringify(laterCall.cardPhases));
    assert.deepEqual(laterCall.stageLabels, ['Eliminatória · Rodada 1', '16 avos de final',
      'Oitavas de final', 'Quartas de final', 'Semifinal', 'Final']);
    assert(laterCall.scrollPreserved, 'atualizar a faixa preserva a posição do jogo escolhido');
    assert.equal(laterCall.hiddenScroll.height, laterCall.hiddenScroll.beforeHeight,
      'refresh com ancestral oculto preserva a última altura medida da faixa');
    assert.equal(laterCall.hiddenScroll.offset, laterCall.hiddenScroll.beforeOffset,
      'o mesmo jogo conserva o deslocamento relativo após reexibir a faixa');
    assert.equal(laterCall.hiddenCardsHeight, laterCall.measuredHeight,
      'ocultar os próprios cartões também preserva a última altura válida');
    assert(laterCall.hiddenScrollPreserved, 'a rolagem permanece no jogo escolhido mesmo após atualização com a faixa oculta: ' +
      JSON.stringify(laterCall.hiddenScroll));
    assert(laterCall.cardFits.every(card => card.scrollHeight <= card.clientHeight + 2),
      'nenhum card seguinte pode cortar o conteúdo: ' + JSON.stringify(laterCall.cardFits));
    assert(laterCall.renders.some(render => render.id === 'later' && render.canEnter && !render.readOnly),
      'jogo posterior já definido permite chamada');
    assert(laterCall.renders.some(render => render.id === 'unknown' && render.readOnly),
      'jogo com duplas a definir permanece informativo');
    assert.deepEqual(laterCall.called, ['sb_test', 'later', 'Quadra 4'], JSON.stringify(laterCall));
    assert(laterCall.earlyUncalled && laterCall.laterCalled, 'chamar o jogo posterior não chama o primeiro');
    assert(laterCall.noCallable.fullCard && laterCall.noCallable.noEmpty,
      'sem confronto chamável, a próxima partida continua como card completo');
    assert.match(laterCall.phaseAdvance || '', /Eliminatória/,
      'fase concluída mostra o avanço dentro da operação');
    assert.equal(laterCall.advancedPhase, 'sb_test',
      'o avanço da operação usa a mesma ação canônica do chaveamento');
    assert(laterCall.refereeAdvanceHidden, 'árbitro pode operar jogos sem receber o botão de avanço de fase');
    await page.setViewportSize({ width:360, height:800 });
    const phaseVisible = await page.evaluate(() => [...document.querySelectorAll('.sp-operations-next .sp-operations-availability')]
      .filter(row => row.querySelector('.sp-operations-stage'))
      .every(row => row.querySelector('.sp-operations-stage').getBoundingClientRect().right <= row.getBoundingClientRect().right + 1));
    assert(phaseVisible, 'a fase de cada card permanece dentro da coluna em tela estreita');
    await page.addScriptTag({ content:fs.readFileSync('js/domain/next-match.js','utf8') });
    const saturated = await page.evaluate(async () => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      root.setAttribute('data-bracket-line-tabs','1');
      window._bracketTabState = { [t.id]:{ category:'A' } };
      t.courtNames = ['Quadra 1'];
      t.phaseTieDecisions = {};
      t.rounds = []; t.phaseRounds = {};
      t.matches = ['busy','outside','a','b','c'].map((id,index) => ({ id, _gameNum:index + 1,
        category:id === 'outside' ? 'B' : 'A', p1:'Atleta em quadra', p2:'Dupla ' + id,
        scheduledAt:new Date(Date.UTC(2026,10,13,8,index)).toISOString() }));
      Object.assign(t.matches[0],{ court:'Quadra 1', courtCalledAt:'2026-11-13T08:00:00Z' });
      t._nJogos = t.matches.length;
      const entry = { ready:true, revision:0, released:{}, postponed:[], postponedReady:[] };
      window._bracketCourtReleaseCache = { [t.id]:entry };
      const readOnly = new Map();
      const render = window.renderMatchCard;
      window.renderMatchCard = function(m, canEnter, tid, num, compact, pending, opts) {
        readOnly.set(m.id, opts.readOnly);
        return render.apply(this, arguments);
      };
      window._bracketOperationsRefresh(t,root);
      const strip = root._bracketOperationsStrip;
      function snapshot() {
        const scroller = strip.querySelector('.sp-operations-next-scroll');
        return { ids:[...scroller.querySelectorAll('.sp-operations-replica')].map(card => card.dataset.operationsBaseMatch),
          skip:!!scroller.querySelector('[data-postpone-next]'), free:window._bracketOperationsSelect(t).freeCourts.length,
          readOnly:[...scroller.querySelectorAll('.sp-operations-replica')].every(card => readOnly.get(card.dataset.operationsBaseMatch)) };
      }
      const full = snapshot();
      entry.released.busy = new Date().toISOString();
      window._bracketOperationsRefresh(t,root);
      return { full, released:snapshot() };
    });
    assert.deepEqual(saturated.full, { ids:['outside','a','b','c'], skip:false, free:0, readOnly:false },
      'a aba A não oculta jogos da categoria B na linha de controle');
    assert.deepEqual(saturated.released.ids, ['outside','a','b','c']);
    assert.equal(saturated.released.free, 1);
    await page.bringToFront();
    await page.mouse.move(-100,-100);
    const fastPinned = await page.evaluate(async () => {
      const t = window._findTournamentById();
      const root = document.querySelector('[data-bracket-tabs-root]');
      window._bracketTabState = {};
      root.removeAttribute('data-bracket-line-tabs');
      const assignments = [['A','B',1,1,[1,2]],['B','B',2,2,[1,2]],['C','C',1,1,[3,4]],
        ['D','C',2,1,[5,6]],['E','C',3,2,[3,4]],['F','C',4,2,[5,6]]].map(([label,category,groupNumber,entry,courts]) =>
        ({label,category,groupNumber,entry,courts,phaseIndex:0}));
      Object.assign(t, {courtCount:6,courtNames:Array.from({length:6},(_,i)=>'Quadra '+(i+1)),currentPhaseIndex:0,
        phases:[{kind:'classification',classification:{partnerRotation:'groups',rotationCategoryRules:
          ['B','C'].map(category=>({category,rounds:2,groupFormation:{mode:'size',value:8},groupAlternation:true}))}}],
        scheduleWindow:{interleavedPlan:{schema:2,groupAssignments:assignments}},
        rounds:[],phaseRounds:{},matches:[]});
      for (const g of assignments) for (let round=1;round<=2;round++) for (let lane=0;lane<2;lane++) {
        const players = Array.from({length:4},(_,n)=>g.label+'-player-'+(lane*4+n));
        t.matches.push({id:g.label+'-'+round+'-'+lane,isMonarch:true,groupIdx:g.groupNumber-1,phaseIndex:0,
          category:g.category,round,scheduledGroupLabel:g.label,_gameNum:t.matches.length+1,
          p1:players.slice(0,2).join(' / '),p2:players.slice(2).join(' / '),team1:players.slice(0,2),team2:players.slice(2)});
      }
      t._nJogos=t.matches.length;
      window.AppStore.currentUser={uid:'org'};
      _bracketOperationsRefresh(t,root);
      await new Promise(resolve=>setTimeout(resolve,180));
      let strip=root._bracketOperationsStrip;
      const head=strip.querySelector('.sp-operations-next-scroll .sp-operations-replica');
      const tail=strip.querySelector('.sp-operations-next-scroll');
      if (!head || !tail) return {missing:true};
      const initial=head.getAttribute('data-operations-base-match');
      const initialPosition=tail.scrollTop;
      await new Promise(resolve=>setTimeout(resolve,350));
      const stationaryAtStart=tail.scrollTop===initialPosition;
      const before=head.getBoundingClientRect().top, initialScroll=tail.scrollTop, panelHeight=tail.closest('.sp-operations-next').getBoundingClientRect().height;
      tail.scrollTop=initialScroll+130;
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const movedWithScroll=head.getBoundingClientRect().top<before-100 && tail.scrollTop>100 && Math.abs(tail.closest('.sp-operations-next').getBoundingClientRect().height-panelHeight)<1;
      const manualPosition=tail.scrollTop;
      await new Promise(resolve=>setTimeout(resolve,5300));
      const manualPositionStable=tail.scrollTop===manualPosition;
      const unpausedConditions=!document.hidden&&!tail.matches(':hover')&&!tail.contains(document.activeElement)&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
      _bracketOperationsRefresh(t,root);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const refreshedScroll=strip.querySelector('.sp-operations-next-scroll');
      const refreshPreserved=Math.abs(refreshedScroll.scrollTop-manualPosition)<1;

      const unique=Array.from(strip.querySelectorAll('[id]')).map(node=>node.id);
      const noDuplicates=new Set(unique).size===unique.length;
      const allFirstRound=assignments.every(g=>[0,1].every(lane=>strip.querySelector('[data-operations-base-match="'+g.label+'-1-'+lane+'"]')));
      const secondaryCount=tail.querySelectorAll('.sp-operations-replica').length;
      const m=t.matches.find(m=>m.id===initial);
      Object.assign(m,{court:'Quadra 1',courtCalledAt:'2026-11-25T12:00:00Z'});
      _bracketOperationsRefresh(t,root);
      const next=strip.querySelector('.sp-operations-next-scroll [data-operations-base-match]').getAttribute('data-operations-base-match');
      _bracketDisposeOperationalSurface(strip,root);
      return {initial,next,movedWithScroll,stationaryAtStart,manualPositionStable,unpausedConditions,refreshPreserved,noDuplicates,allFirstRound,secondaryCount,
        disposed:strip._spNextScrollRestoreObserver===null&&!strip.isConnected};
    });
    assert.equal(fastPinned.initial,'A-1-0',JSON.stringify(fastPinned));
    assert.equal(fastPinned.next,'A-1-1',JSON.stringify(fastPinned));
    assert(fastPinned.movedWithScroll && fastPinned.stationaryAtStart && fastPinned.manualPositionStable && fastPinned.unpausedConditions && fastPinned.refreshPreserved && fastPinned.noDuplicates && fastPinned.allFirstRound && fastPinned.secondaryCount>=12 &&
      fastPinned.disposed,JSON.stringify(fastPinned));
    const controlsPage = await browser.newPage({ viewport:{ width:1100, height:750 } });
    await controlsPage.setContent('<main id="view-container" style="height:2100px;width:1500px"><div id="toolbar" style="position:fixed;top:100px;height:70px"></div>' +
      '<nav data-bracket-tabs-root="1" data-bracket-detail-tabs="1" data-tournament-id="sb_test"></nav>' +
      '<div data-bracket-operations-progress="1" data-operations-tournament-id="sb_test" style="position:absolute;top:300px;height:35px"></div>' +
      '<div data-bracket-operations-strip="1" data-operations-tournament-id="sb_test" style="position:absolute;top:500px"></div></main>');
    await controlsPage.addScriptTag({ content: 'function _bracketPinnedChromeBottom(root) { return root._bracketDetailToolbar.getBoundingClientRect().bottom; }\n' +
      source.slice(source.indexOf('window._bracketFocusOperationsControls = function'), source.indexOf('/* A LARGURA ÚTIL DA CHAVE')) });
    const controls = await controlsPage.evaluate(() => {
      const root = document.querySelector('[data-bracket-tabs-root]');
      root._bracketDetailToolbar = document.getElementById('toolbar');
      window.scrollTo(200, 900);
      const found = window._bracketFocusOperationsControls('sb_test', 'instant');
      return { found, x:window.scrollX, progressTop:document.querySelector('[data-bracket-operations-progress]').getBoundingClientRect().top,
        stripTop:document.querySelector('[data-bracket-operations-strip]').getBoundingClientRect().top };
    });
    assert(controls.found && controls.x === 0 && Math.abs(controls.progressTop - 178) <= 1 && controls.stripTop > controls.progressTop,
      'atalho restaura as barras abaixo dos filtros, a faixa de comando e a rolagem horizontal: ' + JSON.stringify(controls));
    await controlsPage.setContent('<div class="sp-operations-next">' +
      '<div class="sp-operations-replica" data-external-official-draw="1"><div class="sp-match-card" data-match-courts-full="1" data-match-player-busy="0"></div></div>' +
      '<div class="sp-operations-replica" data-external-official-draw="1" data-presence-incomplete="1"><div class="sp-match-card" data-match-courts-full="1" data-match-player-busy="0"></div></div>' +
      '<div class="sp-operations-replica" data-external-official-draw="1" data-presence-incomplete="1"><div class="sp-match-card" data-match-courts-full="1" data-match-player-busy="1"></div></div></div>');
    await controlsPage.addStyleTag({path:'css/bracket.css'});
    const stripeStates=await controlsPage.evaluate(()=>[...document.querySelectorAll('.sp-match-card')]
      .map(card=>({content:getComputedStyle(card,'::after').content,background:getComputedStyle(card,'::after').backgroundImage})));
    assert.equal(stripeStates[0].content,'none','quadra cheia, sem atleta ocupada, fica sem listras');
    assert.match(stripeStates[1].background,/234, 179, 8/,'ausente mostra amarelo e cinza');
    assert.match(stripeStates[2].background,/239, 68, 68/,'atleta em quadra prevalece em vermelho e cinza');
    const tournamentSource = fs.readFileSync('js/views/tournaments.js', 'utf8');
    const headerStart = tournamentSource.indexOf('var _hdrMiddle =');
    assert(headerStart > 0, 'cabeçalho do torneio encontrado');
    const fullscreenMarker = tournamentSource.indexOf('data-tournament-control-fullscreen', headerStart);
    assert(fullscreenMarker > headerStart, 'atalho de tela cheia encontrado no cabeçalho');
    const fullscreenCondition = tournamentSource.slice(
      tournamentSource.lastIndexOf('(isOrg', fullscreenMarker), fullscreenMarker);
    assert.match(fullscreenCondition, /^\(isOrg \? '<button/, 'organizador mantém o comando de tela cheia no cabeçalho');
    assert.doesNotMatch(fullscreenCondition, /matchMedia|max-width/, 'largura estreita não oculta o comando de tela cheia');
    await controlsPage.setContent('<button data-tournament-control-fullscreen onclick="window._toggleTournamentControlFullscreen()" aria-pressed="false">Tela cheia</button>');
    await controlsPage.addScriptTag({ content:tournamentSource.slice(
      tournamentSource.indexOf('window._syncTournamentControlFullscreen = function'),
      tournamentSource.indexOf('window._soloPartnerCandidates = function')) });
    await controlsPage.evaluate(() => {
      window._testFullscreen = false;
      Object.defineProperty(document, 'fullscreenElement', { configurable:true, get:() => window._testFullscreen ? document.documentElement : null });
      document.documentElement.requestFullscreen = () => {
        window._testFullscreen = true;
        document.dispatchEvent(new Event('fullscreenchange'));
        return Promise.resolve();
      };
      document.exitFullscreen = () => {
        window._testFullscreen = false;
        document.dispatchEvent(new Event('fullscreenchange'));
        return Promise.resolve();
      };
    });
    await controlsPage.locator('[data-tournament-control-fullscreen]').click();
    assert.equal(await controlsPage.evaluate(() => window._testFullscreen), true,
      'controle solicita tela cheia a partir do clique');
    assert.equal(await controlsPage.locator('[data-tournament-control-fullscreen]').getAttribute('aria-pressed'), 'true');
    await controlsPage.locator('[data-tournament-control-fullscreen]').click();
    assert.equal(await controlsPage.locator('[data-tournament-control-fullscreen]').getAttribute('aria-pressed'), 'false',
      'sair da tela cheia atualiza o estado do botão');
    await controlsPage.close();
    console.log('✓ Fast 8 só rola manualmente, conserva a posição ao atualizar e descarta a superfície ao sair');
    console.log('✓ faixa replica o card completo e navega três jogos do quarteto e a classificação');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
