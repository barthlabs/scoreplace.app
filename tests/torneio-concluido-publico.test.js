/* O encerramento muda a ficha para leitura pública e retira ações operacionais.
 * Exercita o render real com visitante, participante e organizador. */
'use strict';
const assert = require('assert');
const H = require('./render-harness');
const W = H.sandbox;

function box() {
  return { innerHTML: '', style: {}, dataset: {}, appendChild() {}, querySelector() { return null; },
    querySelectorAll() { return []; }, addEventListener() {}, classList: {
      add() {}, remove() {}, contains() { return false; }
    } };
}
function show(t, role) {
  W.AppStore.tournaments = [t];
  W.AppStore.getVisibleTournaments = () => [t];
  W._findTournamentById = () => t;
  W.AppStore.currentUser = role === 'visitor' ? null : {
    uid: role, email: role === 'org' ? 'org@scoreplace.test' : 'player@scoreplace.test', _profileLoaded: true
  };
  W.AppStore.isCreator = () => role === 'org';
  const c = box();
  W.renderTournaments(c, t.id);
  return c.innerHTML;
}

const t = H.simulate(H.buildDupla(6));
Object.assign(t, { id: 'finished-fixture', name: 'Torneio concluído', sport: 'Beach Tennis',
  creatorUid: 'org', organizerEmail: 'org@scoreplace.test', status: 'finished', tournamentStarted: 123,
  allowPrePublicationRestore: true, rulesContractVersion: 2,
  titleAwards: [{ scope:'overall', winnerName:'Campeão' }] });
for (const role of ['visitor', 'player', 'org']) {
  const html = show(t, role);
  assert(html.length > 10000, `${role}: detalhe carregado`);
  assert(html.includes('Classificação geral'), `${role}: classificação final pública`);
  assert(/<details(?![^>]*\bopen\b)[^>]*><summary[^>]*>[^<]*Classificação geral/.test(html),
    `${role}: classificação final recolhida, com seta para expandir`);
  assert(!html.includes('Voltar ao estado antes do sorteio'), `${role}: sem restauração`);
  assert(!html.includes('Resetar (manter inscritos)'), `${role}: sem reset`);
  assert(!html.includes('Avançar de Fase'), `${role}: sem avanço`);
}

W.AppStore.tournaments = [t];
W.AppStore.currentUser = { uid: 'org', email: 'org@scoreplace.test', _profileLoaded: true };
const bracket = box();
W.renderBracket(bracket, t.id, false);
assert(bracket.innerHTML.length > 10000, 'chave histórica carregada');
assert(!bracket.innerHTML.includes('operational-schedule-'), 'sem faixa de operação');
assert(!bracket.innerHTML.includes('Jogos Prontos'), 'sem chamada para quadra');
assert(!bracket.innerHTML.includes('Avançar</button>'), 'sem avanço de fase na chave');

const matchEdit = /window\._edit(?:Result|Sets)Inline/;
const operationalAction = /window\._(?:editResultInline|editSetsInline|editPendingResult|approveResult|contestResult|revertWO|assignMatchCourtFromSelect|advanceMultiPhase|phaseTiePanelForExisting|handleSortearClick|saveEditedSetsInCard)\(/;
assert(!operationalAction.test(bracket.innerHTML), 'chave encerrada não oferece ações de jogo');
assert(bracket.innerHTML.includes('_openFinalTournamentReport'), 'organização pode abrir relatório pela chave');
assert(show(t, 'org').includes('data-final-report-tool'), 'organização encontra relatório no primeiro bloco');
assert(!show(t, 'visitor').includes('data-final-report-tool'), 'relatório mantém a visibilidade da organização');

function bracketOf(tournament) {
  W.AppStore.tournaments = [tournament];
  W.AppStore.currentUser = { uid: 'org', email: 'org@scoreplace.test', _profileLoaded: true };
  W._findTournamentById = id => W.AppStore.tournaments.find(item => item.id === id);
  const container = box();
  W.renderBracket(container, tournament.id, false);
  return container.innerHTML;
}

const played = t.matches.find(match => match.winner && !match.wo && !match.isBye &&
  typeof match.scoreP1 === 'number' && typeof match.scoreP2 === 'number');
assert(played && !String(played.p1).includes('TBD'), 'controle com jogo realmente disputado');
const done = { ...t, _finished: false };
const active = { ...done, status: 'active' };
const dashboardOptions = { readOnly: true, dashConsensus: true };
const dashboardCard = () => W.renderMatchCard(played, false, t.id, 1, false, null, dashboardOptions);
assert(matchEdit.test(bracketOf(active)), 'o último placar ainda admite correção antes do encerramento');
assert(dashboardCard().includes('data-pending-action="goedit"'), 'dashboard ativa oferece revisão de placar');
assert(matchEdit.test(bracketOf({ ...active, status: 'closed' })), 'fechar inscrições não encerra a chave');

W._setsEditState = { tId: t.id, matchId: played.id };
const historic = bracketOf(done);
assert(!operationalAction.test(historic), 'encerrar retira também o formulário que estava aberto');
assert.strictEqual(W._setsEditState, null, 'o formulário aberto é descartado ao encerrar');
assert(!dashboardCard().includes('data-pending-action'), 'dashboard histórica não oferece alteração de resultado');
const pending = { ...played, winner: null, pendingResult: { proposedBy: 'other', scoreP1: 6, scoreP2: 4 } };
const pendingHtml = W.renderMatchCard(pending, true, t.id, 1, false, null, dashboardOptions);
assert(!operationalAction.test(pendingHtml) && !pendingHtml.includes('data-pending-action'),
  'pendência antiga não permite confirmar, contestar ou editar em torneio já encerrado');
const reopened = bracketOf(active);
assert(matchEdit.test(reopened), 'reabrir devolve o botão de edição');
assert(!reopened.includes('_saveEditedSetsInCard'), 'reabertura não restaura formulário antigo');
assert(!operationalAction.test(bracketOf({ ...active, _finished: true })), 'marcador legado também preserva a consulta');

const repairCalls = [];
const priorFirebase = W.firebase;
const priorCall = W._callCF;
const priorIntegration = W._triggerLateIntegration;
W.firebase = { auth: () => ({ currentUser: { uid: 'org' } }) };
W._callCF = name => { repairCalls.push(name); return Promise.resolve({}); };
W._triggerLateIntegration = () => repairCalls.push('lateIntegration');
bracketOf(done);
assert.deepEqual(repairCalls, [], 'abrir histórico não dispara integração tardia ou reconciliação');
bracketOf(active);
assert(repairCalls.includes('reconcileBracket') && repairCalls.includes('lateIntegration'),
  'torneio ativo ainda recebe os reparos previstos');
W.firebase = priorFirebase;
W._callCF = priorCall;
W._triggerLateIntegration = priorIntegration;

const empty = { ...done, id: 'empty-fixture', enrollmentMode: 'teams', teamSize: 3,
  participants: [], matches: [], rounds: [], groups: [], status: 'finished' };
assert(!bracketOf(empty).includes('window._handleSortearClick'), 'histórico sem chave não oferece gerar jogos');
assert(!show(empty, 'org').includes('window.addTeamFunction'), 'ficha encerrada sem sorteio não adiciona time');
assert(show({ ...empty, status: 'open' }, 'org').includes('window.addTeamFunction'), 'ficha ativa mantém adicionar time');
assert(!show({ ...done, enrollmentMode: 'teams', teamSize: 3 }, 'org').includes('window.addTeamFunction'),
  'ficha encerrada com chave não oferece adicionar time');

W._findTournamentById = id => W.AppStore.tournaments.find(item => item.id === id);
const variants = [
  ['Liga', H.simulateRounds(H.buildViaDraw('Liga', 8, { drawManual: true }))],
  ['Grupos', H.simulate(H.hydrateGroups(H.buildViaDraw('Fase de Grupos + Eliminatórias', 8)))],
  ['Rei/Rainha', H.simulateRounds(H.hydrateMonarchGroups(H.buildViaDraw('Liga', 8, {
    ligaRoundFormat: 'rei_rainha', drawMode: 'rei_rainha', drawManual: true
  })))],
];
for (const [format, tournament] of variants) {
  Object.assign(tournament, { status: 'finished', creatorUid: 'org', organizerEmail: 'org@scoreplace.test', name: format });
  const html = bracketOf(tournament);
  assert.match(html, /card-/, format + ': confrontos continuam em consulta');
  assert.match(html, /J1/, format + ': nomes continuam visíveis');
  assert(!operationalAction.test(html), format + ': sem ações de operação no histórico');
}

const started = H.buildDupla(6);
Object.assign(started, { id: 'started-fixture', name: 'Torneio em andamento', sport: 'Beach Tennis',
  organizerEmail: 'org@scoreplace.test', status: 'active', tournamentStarted: 123,
  allowPrePublicationRestore: true });
assert(!show(started, 'org').includes('Voltar ao estado antes do sorteio'),
  'torneio iniciado não oferece restauração, mesmo com autorização antiga');

let dialogs = 0;
W.showAlertDialog = () => { dialogs++; };
W.AppStore.tournaments = [started];
W._resetTournamentToEnrollment(started.id);
W._restoreTournamentPrePublication(started.id);
assert.strictEqual(dialogs, 0, 'comandos antigos não abrem reset em torneio real iniciado');
W._isTestIdentity = () => true;
const matchesBefore = JSON.stringify(started.matches);
W._devSimulateCurrentPhase(started.id);
assert.strictEqual(JSON.stringify(started.matches), matchesBefore,
  'simulação de teste também não altera torneio real');

// O ensaio no torneio real fica restrito ao período privado de teste.
const devUid = 'B17n7JCXYOfqahlcLZ0fKxGGyUu1';
const rehearsed = H.buildDupla(6);
Object.assign(rehearsed, { id:'rehearsal-fixture', name:'Ensaio publicado',
  sport:'Beach Tennis', creatorUid:devUid, status:'active', isPublic:true,
  organizerOnly:false, rehearsal:{ state:'active', epoch:'x', hash:'y' } });
W.AppStore.tournaments = [rehearsed];
W.AppStore.getVisibleTournaments = () => [rehearsed];
W._findTournamentById = () => rehearsed;
W.AppStore.currentUser = { uid:devUid, email:'dev@scoreplace.test', _profileLoaded:true };
W.AppStore.isCreator = () => true;
const remoteCalls = [];
W.FirestoreDB = { _callFn(name) { remoteCalls.push(name); return Promise.resolve({}); } };
W._falhouCalado = () => () => {};
const published = box();
W.renderTournaments(published, rehearsed.id);
assert(!published.innerHTML.includes('Resetar teste'), 'torneio público não oferece reset de ensaio');
const dialogsBefore = dialogs;
W._realTournamentRehearsalAction(rehearsed.id, 'reset');
assert.strictEqual(dialogs, dialogsBefore, 'ação antiga não abre reset após publicação');
assert(!remoteCalls.includes('resetTournamentToEnrollment'), 'ação antiga não chama reset remoto');
rehearsed.isPublic = false; rehearsed.organizerOnly = true;
const privateTest = box();
W.renderTournaments(privateTest, rehearsed.id);
assert(privateTest.innerHTML.includes('_realTournamentRehearsalAction'), 'ensaio ativo privado oferece restauração canônica');
W._isDeveloperIdentity = () => true;
rehearsed.rehearsal.state = 'resetting';
W.renderTournaments(privateTest, rehearsed.id);
assert(privateTest.innerHTML.includes('_realTournamentRehearsalAction'), 'reset interrompido no teste privado pode ser retomado');
rehearsed.isPublic = true;
W.renderTournaments(privateTest, rehearsed.id);
assert(!privateTest.innerHTML.includes('_realTournamentRehearsalAction'), 'torneio público mantém a restrição da callable de recuperação');

async function checkRehearsalReset() {
  const makeTest = (checkpointState, preserve = true) => ({
    ...H.buildDupla(6), id:'reset-fixture', name:'Teste privado', creatorUid:devUid,
    status:'active', isPublic:false, organizerOnly:true, testModeEnabled:true,
    preserveDrawOnTestReset:preserve, rehearsal:{ state:'active', mode:'preDraw', epoch:'r1', hash:'h1' },
    drawCheckpoint:checkpointState ? { state:checkpointState, epoch:'d1', hash:'dh1' } : undefined
  });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  async function invoke(tournament, action, response, reject) {
    W.AppStore.tournaments = [tournament];
    W.AppStore.currentUser = { uid:devUid, email:'dev@scoreplace.test', _profileLoaded:true };
    const calls = [], applied = [], notices = [];
    let confirm, title, message;
    W.showAlertDialog = (header, body, accepted) => { title = header; message = body; confirm = accepted; };
    W.showNotification = (header, body, kind) => notices.push({ header, body, kind });
    W.FirestoreDB = { _callFn(name, data) {
      calls.push({ name, data });
      return reject ? Promise.reject(reject) : Promise.resolve(response);
    } };
    W._applyCFTournament = (id, value) => applied.push({ id, value });
    W._realTournamentRehearsalAction(tournament.id, action);
    if (confirm) { confirm(); await tick(); }
    return { calls, applied, notices, title, message };
  }
  for (const state of ['active', 'capturing', 'resetting']) {
    const tournament = makeTest(state);
    const restored = { ...tournament, matches:[], drawCheckpoint:{ state:'active', epoch:'d1', hash:'dh1' } };
    const result = await invoke(tournament, 'reset', { ok:true, mode:'testModePostDraw', tournament:restored });
    assert.equal(result.calls[0].data.restoreMode, 'testModePostDraw', `${state}: usa checkpoint pós-sorteio`);
    assert.match(result.title, /grupos sorteados/, `${state}: confirmação corresponde ao reset`);
    assert.match(result.message, /placares, chamadas, W\.O\./, `${state}: explica o que será zerado`);
    assert.strictEqual(result.applied[0].value, restored, `${state}: aplica somente retorno canônico`);
    assert.equal(result.applied[0].value.rehearsal.state, 'active', `${state}: ensaio continua disponível`);
  }
  const regular = await invoke(makeTest(null, false), 'reset', { ok:true, tournament:makeTest(null, false) });
  assert.equal(regular.calls[0].data.restoreMode, 'rehearsal', 'sem sorteio preservado usa fotografia do ensaio');
  const finishing = await invoke(makeTest(null, false), 'finish', { ok:true, tournament:makeTest(null, false) });
  assert.equal(finishing.calls[0].data.restoreMode, 'rehearsal', 'encerrar ensaio usa a própria fotografia');
  const noMode = await invoke(makeTest('active'), 'reset', { ok:true, tournament:makeTest('active') });
  assert.equal(noMode.applied.length, 0, 'resposta sem modo não atualiza a ficha');
  assert.equal(noMode.notices.at(-1).kind, 'error', 'resposta sem modo informa erro');
  const badCheckpoint = await invoke(makeTest('active'), 'reset', {
    ok:true, mode:'testModePostDraw', tournament:makeTest('resetting')
  });
  assert.equal(badCheckpoint.applied.length, 0, 'checkpoint não ativo não atualiza a ficha');
  assert.equal(badCheckpoint.notices.at(-1).kind, 'error', 'checkpoint não ativo informa erro');
  const denied = await invoke({ ...makeTest('active'), testModeEnabled:false }, 'reset', null,
    new Error('O torneio não está habilitado para preservar o sorteio em teste.'));
  assert.equal(denied.applied.length, 0, 'teste desligado não atualiza a ficha');
  assert.match(denied.notices.at(-1).body, /não está habilitado/, 'recusa do servidor é visível');
  const incomplete = makeTest('capturing');
  incomplete.rehearsal = { state:'capturing', step:'verification-failed' };
  const blocked = await invoke(incomplete, 'reset', { ok:true });
  assert.equal(blocked.calls.length, 0, 'fotografia de ensaio incompleta não inicia reset');
}

async function checkSavedOrganizerLinks() {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const read = name => fs.readFileSync(path.join(__dirname, '../js/views', name + '.js'), 'utf8');
  const id = 'fixture-organizador';
  const form = {};
  const inputs = new Map();
  const redirects = [];
  const effects = [];
  const notices = [];
  let tournament = { id, maxParticipants:16, participants:[] };
  const browser = {
    AppStore: { currentUser:{uid:'org'} },
    _findTournamentById: () => tournament,
    _souOrganizador: () => true,
    _isUserOrgOrCoHost: () => true,
    location: { hash:'#participantes/' + id, replace:href => redirects.push(href) },
    setupCreateTournamentModal: () => effects.push('montar editor'),
    _requestTournamentCategoryNormalization: () => effects.push('normalizar categorias'),
    _autoAssignCategoriesAsync: () => effects.push('atribuir categorias'),
    _createTournamentEditorRoot: () => form,
    _createTournamentEditorField: () => null,
    _doAddParticipant: () => effects.push('incluir participante'),
    _addPlaceholdersCore: () => effects.push('reservar vagas'),
    FirestoreDB: { _callFn: () => effects.push('completar vagas') }
  };
  const context = vm.createContext({
    window:browser,
    document:{ getElementById:key => inputs.get(key) || null },
    showNotification:title => notices.push(title),
    editedTestSettings: () => effects.push('processar edição')
  });
  function loadSection(source, begin, end) {
    const offset = source.indexOf(begin);
    const limit = source.indexOf(end, offset);
    assert(offset >= 0 && limit > offset, 'seção do renderizador encontrada');
    vm.runInContext(source.slice(offset, limit), context);
  }
  vm.runInContext(read('tournaments-org-tools'), context);
  const categorySource = read('tournaments-categories');
  loadSection(categorySource, 'window.renderCategoryManagerPage = function', '// Central re-render:');
  const editorSource = read('create-tournament');
  loadSection(editorSource, 'function _isTournamentClosedForEditor(', '// Expor setupCreateTournamentModal');
  loadSection(editorSource, 'window._saveTournamentClickHandler = async function', '  const btnSave = document.getElementById');

  const returnLink = '#tournaments/' + id;
  for (const state of [{status:'finished', _finished:false}, {status:'active', _finished:true}]) {
    tournament = { ...tournament, ...state };
    effects.length = 0;
    redirects.length = 0;
    const participants = box();
    browser.renderAddParticipantPage(participants, id);
    assert(!participants.innerHTML.includes('addpart-name-'), 'link antigo não exibe inclusão');
    assert.strictEqual(redirects.at(-1),returnLink);

    const oldPanel = { remove: () => inputs.delete('organizer-participant-tools') };
    inputs.set('organizer-participant-tools',oldPanel);
    inputs.set('addpart-name-' + id,{value:'Pessoa sintética'});
    inputs.set('addpart-ph-' + id,{value:'3'});
    browser._openParticipantTools(id);
    assert(!inputs.has('organizer-participant-tools'), 'encerramento fecha o painel preexistente');
    browser._pageAddParticipant(id);
    browser._pageAddPlaceholders(id);
    await browser._pageFillPlaceholders(id);

    const categories = box();
    const previousCategoryRender = browser._catManagerRender;
    browser.renderCategoryManagerPage(categories, id);
    assert(!categories.innerHTML && browser._catManagerRender === previousCategoryRender,
      'histórico não monta gestão de categorias');
    assert.strictEqual(redirects.at(-1),returnLink);

    const editor = box();
    browser._editRouteFreshId = id;
    browser._editRouteLoadedTournament = {id, tournament};
    browser._legacyFormatLinkTarget = id;
    browser.renderCreateTournamentPage(editor, id);
    assert.match(editor.innerHTML,/Torneio encerrado/);
    assert(editor.innerHTML.includes(returnLink), 'edição oferece retorno à consulta');
    assert.strictEqual(browser._legacyFormatLinkTarget,null, 'link de formato não conserva intenção de editar');

    // O editor pode ter sido montado enquanto o torneio ainda estava ativo.
    inputs.set('edit-tournament-id',{value:id});
    browser._editingTournament = {id,status:'active'};
    await browser._saveTournamentClickHandler();
    assert.strictEqual(notices.at(-1),'Torneio encerrado');
    assert.deepStrictEqual(effects, [], 'encerrado não hidrata formulário, normaliza ou processa alteração');
  }

  for (const status of ['closed','active',undefined]) {
    tournament = { ...tournament, status, _finished:false };
    const participants = box();
    browser.renderAddParticipantPage(participants, id);
    assert(participants.innerHTML.includes('addpart-name-'), 'controle mantém inclusão quando só fecharam inscrições ou reabriram');
    browser._editRouteFreshId = id;
    browser._editRouteLoadedTournament = {id, tournament};
    effects.length = 0;
    browser.renderCreateTournamentPage(box(), id);
    assert.deepStrictEqual(effects, ['montar editor']);
  }

  browser._editRouteFreshId = '';
  browser._editRouteLoadedTournament = null;
  browser._openEditTournamentFresh = () => false;
  const failedRead = box();
  effects.length = 0;
  browser.renderCreateTournamentPage(failedRead,id);
  assert.match(failedRead.innerHTML,/Não foi possível carregar/);
  assert.deepStrictEqual(effects, [], 'sem leitura fresca não monta editor');
}

Promise.all([checkRehearsalReset(), checkSavedOrganizerLinks()]).then(() => console.log('✅ torneio concluído e reset privado pós-sorteio')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
