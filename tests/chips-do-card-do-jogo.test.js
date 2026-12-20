/* OS DOIS CHIPS DO RODAPÉ DO CARD — "📅 Propor datas" e "💬 grupo de whats"
 *
 * ⚠️ O botão se chamava "Combinar jogo(s)" até a 2.0.75 — o dono renomeou pra "Propor
 * datas". As asserções abaixo casam pelo nome NOVO; o nome velho só sobrevive nesta
 * nota, pra quem for procurar por ele no git.
 *
 * POR QUE ESTE TESTE EXISTE (ago/2026): relato de REGRESSÃO na 1.7.76 — o
 * participante teria perdido os balõezinhos e o botão do grupo de WhatsApp nos
 * jogos. A investigação MEDIU e não achou regressão: `_cardFooterChips` tem UM
 * único commit na vida (v1.2.2) e o render nunca foi tocado; rodando o doc REAL
 * do Confra pelas funções REAIS, os 124 jogadores dos 31 grupos ativos viam os
 * dois chips. Ou seja: não havia o que restaurar.
 *
 * O que NÃO existia era ESTE teste. Os dois chips são irmãos com GATE COMUM
 * (jogador do confronto + rodada atual + jogo sem resultado), e o gate mora em
 * schedule-poll.js e é consumido por wa-group.js. Quem quebrar o gate derruba
 * OS DOIS DE UMA VEZ, em silêncio — todos os call sites são guardados por
 * `typeof === 'function'`, então função sumida não estoura: o botão só some.
 * É exatamente o tipo de falha que passa no gate e chega no dono.
 *
 * Trava aqui: (1) o comportamento nos dois formatos, (2) os recortes do gate que
 * DEVEM esconder, (3) a fiação — o render tem que continuar chamando os chips e
 * o wa-group tem que continuar usando o gate do schedule-poll em vez de
 * reimplementá-lo (duas cópias divergiriam e o dono veria um botão sem o outro).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { sandbox } = require('./render-harness');

vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'domain', 'match-timing.js'), 'utf8'),
  sandbox, { filename: 'match-timing.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'schedule-poll.js'), 'utf8'),
  sandbox, { filename: 'schedule-poll.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'wa-group.js'), 'utf8'),
  sandbox, { filename: 'wa-group.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'domain', 'court-occupancy.js'), 'utf8'),
  sandbox, { filename: 'court-occupancy.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'domain', 'next-match.js'), 'utf8'),
  sandbox, { filename: 'next-match.js' });
const W = sandbox;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('  ✗', m); } };

console.log('──── chips-do-card-do-jogo ────');

// ─── cenário 1: Liga 1v1, rodada ativa, eu sou jogador ────────────────────────
function mkLiga() {
  return {
    id: 'T1', name: 'Liga', format: 'Liga', status: 'active', resultEntry: 'players',
    participants: [{ uid: 'u1' }, { uid: 'u2' }, { uid: 'u3' }, { uid: 'u4' }],
    matches: [],
    rounds: [{
      round: 1, status: 'active', matches: [
        { id: 'm1', p1: 'J1', p2: 'J2', team1Uids: ['u1'], team2Uids: ['u2'], round: 1 },
        { id: 'm2', p1: 'J3', p2: 'J4', team1Uids: ['u3'], team2Uids: ['u4'], round: 1 }
      ]
    }]
  };
}
function comUsuario(t, cu) {
  W.AppStore.tournaments = [t];
  W.AppStore.currentUser = cu;
  W._findTournamentById = () => t;
  W._currentBracketTournament = t;
}

let t = mkLiga();
let m = t.rounds[0].matches[0];
comUsuario(t, { uid: 'u1', displayName: 'J1', email: 'j1@x.com' });

ok(!!W._schCardChip(t, m), 'o chip "Propor datas" aparece pro jogador do confronto na rodada atual');
ok(!!W._waGrpCardChip(t, m), 'o chip do grupo de WhatsApp aparece pro jogador do confronto na rodada atual');

const cardHtml = W.renderMatchCard(m, true, t.id, 1);
ok(/Propor/i.test(cardHtml), 'o card RENDERIZADO traz o "Propor datas" (fiação _cardFooterChips viva)');
// SEM link ainda, o rótulo é a AÇÃO ("Criar grupo dos seus jogos"); "de whats de
// jogo" só entra depois que o grupo existe (v1.7.24). Travo os DOIS estados.
ok(/Criar grupo/i.test(cardHtml), 'o card RENDERIZADO traz o botão de CRIAR o grupo (ainda sem link)');
ok(/_waGrpOpen\(/.test(cardHtml), 'o botão do grupo está fiado na ação real (_waGrpOpen)');

// ─── cenário 1b: evento concentrado não negocia data e concentra a operação ───
// A distinção é o contrato persistido do pré-sorteio (`scheduleWindow.days`),
// nunca o nome do torneio ou a diferença de dias do calendário.
const tConcentrado = mkLiga();
tConcentrado.courtNames = ['Quadra 4', 'Quadra 5'];
tConcentrado.scheduleWindow = { version: 1, days: [
  { day: '2026-10-22', startTime: '18:00', endTime: '23:59', categoryFlow: 'rounds' }
] };
tConcentrado.competitionTeams = [{ id: 'venom', name: 'VENOM' }];
const mConcentrado = tConcentrado.rounds[0].matches[0];
mConcentrado.category = 'Fem Light';
mConcentrado.p1CompetitionTeamId = 'venom';
mConcentrado.team1Obj = { competitionTeamId: 'venom', competitionTeamColor: 'hsl(320 80% 45%)' };
comUsuario(tConcentrado, { uid: 'u1', displayName: 'J1', email: 'j1@x.com' });
const souOrgOriginal = W._souOrganizador;
const authorityOriginal = W._isUserAuthority;
W._souOrganizador = function () { return true; };
W._isUserAuthority = function () { return true; };
const cardConcentrado = W.renderMatchCard(mConcentrado, true, tConcentrado.id, 1);
W._souOrganizador = souOrgOriginal;
W._isUserAuthority = authorityOriginal;
ok(/>Fem Light<\/span>/.test(cardConcentrado) && !/Categoria|Jogar até|Propor datas/.test(cardConcentrado),
  'evento concentrado mostra somente a categoria e não convida atletas a negociar prazo/data');
ok(/sp-match-court/.test(cardConcentrado) && /<option value=""[^>]*>Sem quadra<\/option>/.test(cardConcentrado) && !/📍 Sem quadra/.test(cardConcentrado),
  'evento concentrado mantém somente o seletor de quadra, sem pino decorativo');
const concurrent = tConcentrado.rounds[0].matches[1];
concurrent.team1Uids = ['u1'];
concurrent.court = 'Quadra 5';
concurrent.courtCalledAt = '2026-10-22T18:00:00Z';
const collectOriginal = W._collectAllMatches;
W._collectAllMatches = function () { return tConcentrado.rounds[0].matches; };
W._isUserAuthority = function () { return true; };
const busyCard = W.renderMatchCard(mConcentrado, true, tConcentrado.id, 1);
ok(/data-match-player-busy="1"/.test(busyCard) && /Atleta em quadra/.test(busyCard),
  'jogo com atleta ativo em outra quadra recebe borda vermelha e explicação');
ok(/aria-label="Quadra" disabled/.test(busyCard) && /aria-label="Confirmar chamada para a quadra" disabled/.test(busyCard),
  'atribuição e chamada de quadra ficam desativadas enquanto atleta joga');
delete concurrent.courtCalledAt;
delete concurrent.court;
concurrent.team1Uids = ['u3'];
W._collectAllMatches = collectOriginal;
W._isUserAuthority = authorityOriginal;
const bracketSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'bracket.js'), 'utf8');
ok(/sp-ready-court-select/.test(bracketSource) && !/style="[^"]*background:rgba\(16,185,129,0\.14\)/.test(bracketSource),
  'seletor da rota de jogos prontos usa classe CSS para sinalizar quadra ocupada');
ok(/sp-match-team-tag--vertical/.test(cardConcentrado) && />VENOM<\/span>/.test(cardConcentrado) && !/>Time: VENOM<\/span>/.test(cardConcentrado),
  'o nome do time vira uma tag vertical colorida e não repete “Time:”');
ok(!/Criar grupo/.test(cardConcentrado),
  'evento concentrado não oferece grupo de jogo: atletas não negociam a partida');
W._isUserAuthority = function () { return true; };
mConcentrado.court = 'Quadra 4';
mConcentrado.courtCalledAt = new Date(Date.now() - 2 * 60 * 1000).toISOString();
const activeCourtCard = W.renderMatchCard(mConcentrado, true, tConcentrado.id, 1);
ok(/data-active-court-change="m1"/.test(activeCourtCard) && /_changeActiveMatchCourt/.test(activeCourtCard) &&
  /Quadra 4/.test(activeCourtCard) && /Quadra 5/.test(activeCourtCard),
  'jogo chamado oferece troca de quadra no próprio card');
ok(/data-active-court-change="m1"/.test(W.renderMatchCard({ ...mConcentrado, startedAt: new Date().toISOString(), scoreP1: 1 }, true, tConcentrado.id, 1)),
  'jogo em andamento mantém a troca disponível mesmo após começar o placar');
ok(!/data-active-court-change/.test(W.renderMatchCard({ ...mConcentrado, winner: 'J1', resultAt: new Date().toISOString() }, true, tConcentrado.id, 1)),
  'jogo concluído não oferece transferência');
ok(!/data-active-court-change/.test(W.renderMatchCard(mConcentrado, false, tConcentrado.id, 1, false, null, { readOnly: true })),
  'card de leitura não oferece transferência');
ok(/data-cancel-court-action/.test(W.renderMatchCard(mConcentrado, true, tConcentrado.id, 1)),
  'Cancelar aparece para a chamada sem placar');
ok(/data-cancel-court-action/.test(W.renderMatchCard({ ...mConcentrado, startedAt: new Date(Date.now() - 60 * 1000).toISOString() }, true, tConcentrado.id, 1)),
  'Cancelar permanece disponível se este jogo começou mas segue sem placar');
ok(!/data-cancel-court-action/.test(W.renderMatchCard({ ...mConcentrado, courtCalledAt: new Date(Date.now() - 15 * 60 * 1000).toISOString() }, true, tConcentrado.id, 1)),
  'Cancelar desaparece após o prazo da chamada e aquecimento mais cinco minutos');
ok(!/data-cancel-court-action/.test(W.renderMatchCard({ ...mConcentrado, pendingResult: { scoreP1: 6, scoreP2: 3 } }, true, tConcentrado.id, 1)),
  'Cancelar desaparece quando há proposta de placar');
ok(!/data-cancel-court-action/.test(W.renderMatchCard({ ...mConcentrado, winner: 'p1', resultAt: '2026-10-22T18:40:00Z' }, true, tConcentrado.id, 1)),
  'Cancelar desaparece depois do resultado lançado');
W._isUserAuthority = authorityOriginal;
ok(W._waGrpCardChip(tConcentrado, mConcentrado, { semCabecalhoDeGrupo: true }) === '',
  'dashboard também não oferece criar grupo em torneio com agenda operacional');

const tComQuadra = mkLiga();
const mComQuadra = tComQuadra.rounds[0].matches[0];
mComQuadra.scheduledAt = '2026-10-22T21:00:00.000Z';
mComQuadra.court = 'Quadra 4';
comUsuario(tComQuadra, { uid: 'u1', displayName: 'J1' });
ok(W._waGrpCardChip(tComQuadra, mComQuadra, { semCabecalhoDeGrupo: true }) === '',
  'jogo com data, hora e quadra definidos não oferece criar grupo mesmo fora da agenda concentrada');
mComQuadra.scheduledAt = { seconds: 1792702800, nanoseconds: 0 };
ok(W._waGrpCardChip(tComQuadra, mComQuadra, { semCabecalhoDeGrupo: true }) === '',
  'Timestamp do Firestore também conta como horário definido');
mComQuadra.waGroup = { link: 'https://chat.whatsapp.com/ABC123' };
ok(/_waGrpOpenLink/.test(W._waGrpCardChip(tComQuadra, mComQuadra, { semCabecalhoDeGrupo: true })),
  'link de grupo já existente continua acessível no jogo agendado');
delete mComQuadra.waGroup;
delete mComQuadra.court;
ok(/Criar grupo/.test(W._waGrpCardChip(tComQuadra, mComQuadra, { semCabecalhoDeGrupo: true })),
  'data sem quadra em torneio distribuído ainda permite combinar pelo WhatsApp');

const tDistribuido = mkLiga();
tDistribuido.rounds[0].matches[0].court = 'Quadra 9';
comUsuario(tDistribuido, { uid: 'u1', displayName: 'J1', email: 'j1@x.com' });
const cardDistribuido = W.renderMatchCard(tDistribuido.rounds[0].matches[0], true, tDistribuido.id, 1);
ok(!/sp-match-court/.test(cardDistribuido),
  'torneio distribuído não expõe quadra no card mesmo se houver valor legado');

// Data definida substitui a ação no mesmo slot canônico, em azul-claro. O card
// não pode continuar dizendo "Propor datas" depois de o organizador marcar.
m.scheduledAt = '2026-09-18T14:00:00.000Z';
m.scheduledKind = 'organizer';
const scheduledCard = W.renderMatchCard(m, true, t.id, 1);
ok(/18\/09 às 11:00/.test(scheduledCard), 'data e hora definidas aparecem no card');
ok(!/Propor datas/.test(scheduledCard), 'data definida substitui o botão "Propor datas"');
ok(/#7dd3fc/.test(scheduledCard), 'a data definida usa azul-claro');
ok(/button/.test(scheduledCard) && /_schOpenMatch/.test(scheduledCard), 'o horário definido continua sendo botão para reagendar');
ok(/data-schedule-chip/.test(scheduledCard), 'o card expõe o slot canônico do agendamento');
ok(/data-match-time-status/.test(scheduledCard) && !/Agendado:/.test(scheduledCard),
  'o cabeçalho mantém o slot de linha do tempo sem duplicar o agendamento que já é reagendável no rodapé');
const slotAgendado = { innerHTML: '', getAttribute: function (k) { return k === 'data-schedule-match-id' ? m.id : null; } };
const slotLinhaDoTempo = {
  innerHTML: '',
  getAttribute: function (k) {
    if (k === 'data-match-time-match-id') return m.id;
    if (k === 'data-match-time-tournament-id') return t.id;
    return null;
  }
};
const queryOriginal = W.document.querySelectorAll;
W.document.querySelectorAll = function (q) {
  if (q === '[data-schedule-chip]') return [slotAgendado];
  if (q === '[data-match-time-status]') return [slotLinhaDoTempo];
  return [];
};
W._schRefreshCardChip(t, m);
W.document.querySelectorAll = queryOriginal;
ok(/18\/09 às 11:00/.test(slotAgendado.innerHTML) && !/Propor datas/.test(slotAgendado.innerHTML),
  'ao definir, o slot do card aberto é atualizado antes do snapshot remoto');
ok(!/Agendado:/.test(slotLinhaDoTempo.innerHTML),
  'ao definir, a linha sob o número não duplica o horário que o chip reagendável já mostra');
m.scheduledAt = ''; m.scheduledKind = '';

// O card de chamada mantém categoria e grupo após o refresh local da agenda.
const savedTimeline = W._matchCardTimelineTextHtml;
const savedConcentrated = W._isConcentratedTournament;
const savedChip = W._schCardChip;
const groupMatch = { id: 'group-call', category: 'Masc C' };
const groupTournament = { id: 'group-event' };
const operationSlot = {
  innerHTML: '',
  getAttribute: key => ({ 'data-match-time-match-id': groupMatch.id,
    'data-match-time-tournament-id': groupTournament.id,
    'data-operations-group': 'Grupo 1' })[key] || null
};
const plainSlot = {
  innerHTML: '',
  getAttribute: key => ({ 'data-match-time-match-id': groupMatch.id,
    'data-match-time-tournament-id': groupTournament.id })[key] || null
};
W.document.querySelectorAll = q => q === '[data-match-time-status]' ? [operationSlot, plainSlot] : [];
W._schCardChip = () => '';
W._isConcentratedTournament = () => true;
W._matchCardTimelineTextHtml = () => '<span>Masc C</span>';
W._schRefreshCardChip(groupTournament, groupMatch);
ok(operationSlot.innerHTML.includes('Masc C · Grupo 1') &&
  !operationSlot.innerHTML.includes('sp-operations-category-label') &&
  operationSlot.innerHTML.match(/Masc C/g)?.length === 1,
  'refresh do evento concentrado mantém categoria e grupo uma vez');
ok(plainSlot.innerHTML === '<span>Masc C</span>',
  'slot sem grupo conserva o HTML atualizado');
W._isConcentratedTournament = () => false;
W._matchCardTimelineTextHtml = () => '<span>🕒 18/09 às 11:00</span>';
W._schRefreshCardChip(groupTournament, groupMatch);
ok(operationSlot.innerHTML.includes('Grupo 1') && operationSlot.innerHTML.includes('18/09 às 11:00'),
  'refresh de torneio distribuído conserva grupo e horário');
W.document.querySelectorAll = queryOriginal;
W._matchCardTimelineTextHtml = savedTimeline;
W._isConcentratedTournament = savedConcentrated;
W._schCardChip = savedChip;

// ─── a linha abaixo de JOGO N tem uma única precedência ───────────────────────
const tLinhaDoTempo = mkLiga();
tLinhaDoTempo.phases = [{
  startDate: '2026-09-02T00:00:00-03:00',
  endDate: '2026-11-12T23:00:00-03:00',
  // A eliminatória não precisa de `rounds` duplicado: os cinco cortes dizem que
  // existem seis rodadas e são a fonte do prazo de cada confronto.
  roundBounds: [
    '2026-09-30T23:00:00-03:00', '2026-10-16T23:00:00-03:00',
    '2026-10-26T23:00:00-03:00', '2026-11-05T23:00:00-03:00',
    '2026-11-11T23:00:00-03:00'
  ]
}];
const mLinhaDoTempo = tLinhaDoTempo.rounds[0].matches[0];
mLinhaDoTempo.round = 1;
comUsuario(tLinhaDoTempo, { uid: 'u1', displayName: 'J1' });
const cardComPrazo = W.renderMatchCard(mLinhaDoTempo, true, tLinhaDoTempo.id, 1);
ok(/Jogar até/.test(cardComPrazo) && /30\/09 23:00/.test(cardComPrazo),
  'R2 mostra o primeiro limite configurado, não o fim do torneio');
mLinhaDoTempo.round = 2;
const cardDaR3 = W.renderMatchCard(mLinhaDoTempo, true, tLinhaDoTempo.id, 1);
ok(/Jogar até/.test(cardDaR3) && /16\/10 23:00/.test(cardDaR3),
  'R3 mostra o segundo limite configurado, sem depender de phases[].rounds');

mLinhaDoTempo.scheduledAt = '2026-10-12T22:00:00.000Z';
const cardMarcado = W.renderMatchCard(mLinhaDoTempo, true, tLinhaDoTempo.id, 1);
ok(/12\/10 às 19:00/.test(cardMarcado) && !/Agendado:/.test(cardMarcado),
  'horário marcado aparece no chip reagendável sem repetir "Agendado:" no cabeçalho');

mLinhaDoTempo.winner = 'J1';
mLinhaDoTempo.completedAt = '2026-10-11T00:00:00.000Z';
mLinhaDoTempo.resultAt = '2026-10-13T00:31:00.000Z';
const cardJogado = W.renderMatchCard(mLinhaDoTempo, false, tLinhaDoTempo.id, 1);
ok(/Jogado em/.test(cardJogado) && /12\/10 21:31/.test(cardJogado) &&
  !/Agendado:|Jogar até/.test(cardJogado),
  'placar concluído vence agendamento e prazo pela hora do último resultado, não por data anterior');

let tLink = mkLiga();
tLink.rounds[0].matches[0].waGroup = { link: 'https://chat.whatsapp.com/ABC123', byName: 'J1' };
comUsuario(tLink, { uid: 'u1', displayName: 'J1' });
const cardLink = W.renderMatchCard(tLink.rounds[0].matches[0], true, tLink.id, 1);
ok(/de whats de jogo/i.test(cardLink), 'com o grupo já criado, o card mostra "Seu grupo de whats de jogo"');
ok(/_waGrpOpenLink\(/.test(cardLink), 'com link, o clique ABRE o grupo direto (_waGrpOpenLink)');

// ─── cenário 2: os recortes do gate que DEVEM esconder ────────────────────────
// (a) não sou jogador deste confronto
const outro = t.rounds[0].matches[1];
ok(!W._schCardChip(t, outro), 'no jogo dos OUTROS o "Propor datas" não aparece');
ok(!W._waGrpCardChip(t, outro), 'no jogo dos OUTROS o botão de grupo não aparece');

// (b) jogo já decidido
let tFim = mkLiga(); tFim.rounds[0].matches[0].winner = 'J1';
comUsuario(tFim, { uid: 'u1', displayName: 'J1' });
ok(!W._schCardChip(tFim, tFim.rounds[0].matches[0]), 'jogo com resultado não oferece "Propor datas"');
ok(!W._waGrpCardChip(tFim, tFim.rounds[0].matches[0]), 'jogo com resultado não oferece grupo');

// (c) quem desligou WhatsApp no perfil perde SÓ o chip do grupo — o "Propor datas"
//     jogo" é enquete DENTRO do app e não depende do WhatsApp. Os dois gates são
//     independentes NESTE eixo; juntá-los tiraria a enquete de quem só não quer zap.
t = mkLiga(); m = t.rounds[0].matches[0];
comUsuario(t, { uid: 'u1', displayName: 'J1', notifyWhatsApp: false });
ok(!W._waGrpCardChip(t, m), 'notifyWhatsApp:false esconde o botão do grupo');
ok(!!W._schCardChip(t, m), 'notifyWhatsApp:false NÃO esconde o "Propor datas" (enquete é dentro do app)');

// ─── cenário 3: Rei/Rainha — o chip é ÚNICO por GRUPO, não por jogo ───────────
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, '_confra-monarch-fixture.json'), 'utf8'));
const gms = FIX.matches.filter(x => x.monarchGroup === 0).map(x => JSON.parse(JSON.stringify(x)));
const players = [], puids = [];
gms.forEach(x => {
  (x.team1 || []).concat(x.team2 || []).forEach(n => { if (players.indexOf(n) < 0) players.push(n); });
  (x.team1Uids || []).concat(x.team2Uids || []).forEach(u => { if (puids.indexOf(u) < 0) puids.push(u); });
});
const tM = {
  id: 'tour_1780009816637', name: 'Confra', format: 'Liga', drawMode: 'rei_rainha',
  status: 'active', resultEntry: 'players',
  participants: JSON.parse(JSON.stringify(FIX.participants)), matches: [],
  rounds: [{
    round: 1, format: 'rei_rainha', status: 'active', matches: gms,
    monarchGroups: [{ name: 'R1 Grupo A', players: players, playersUids: puids, matches: gms }]
  }]
};
comUsuario(tM, { uid: puids[0], displayName: players[0] });
ok(!!W._schGroupChip(tM, gms), 'Rei/Rainha: o "Propor datas" aparece no cabeçalho do MEU grupo');
ok(!!W._waGrpGroupChip(tM, gms), 'Rei/Rainha: o botão do grupo aparece no cabeçalho do MEU grupo');
ok(!W._waGrpCardChip(tM, gms[0]), 'Rei/Rainha: o chip por JOGO é suprimido (é 1 por grupo, senão viram 3 iguais)');

// grupo inteiro concluído → o chip de grupo some
const gmsFim = gms.map(x => Object.assign({}, x, { winner: x.p1 }));
ok(!W._waGrpGroupChip(tM, gmsFim), 'Rei/Rainha: grupo concluído não oferece mais o grupo de whats');

// ─── cenário 3b: TROCOU O NOME depois do sorteio (a falha real do Confra) ─────
// `monarchGroups[i].players[]` guarda o RÓTULO DO DIA DO SORTEIO e ENVELHECE.
// Quem troca o displayName parava de casar no próprio grupo → sumia o selo
// "SEU GRUPO" e OS DOIS chips juntos. MEDIDO em produção (ago/2026): 5 dos 124
// jogadores nesse estado — Fabi2401@→Dani Bataglia, Marina Turri→Marina Cegal,
// RODRIGO UNGER PIRES DA SILVA→Rodrigo Unger, Mariana C→Mariana Ciocci,
// Adriana→Adriana Rosa. `playersUids` sempre esteve ali: identidade é o UID.
function renderComUsuario(tt, cu) {
  comUsuario(tt, cu);
  const c = {
    innerHTML: '', style: {}, dataset: {}, classList: { add() {}, remove() {}, contains() { return false; } },
    setAttribute() {}, getAttribute() { return null; }, appendChild() {}, addEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, scrollTo() {}, focus() {}
  };
  W.renderBracket(c, tt.id, false);
  // 1.9.40: a chave pinta em DUAS tacadas (topo agora, corpo no quadro seguinte).
  // No headless não há quadro nenhum — a descarga síncrona traz o corpo pra este teste
  // medir a chave INTEIRA, que é o que ele existe pra medir.
  if (typeof W._flushBracketPaint === "function") W._flushBracketPaint();
  return c.innerHTML || '';
}
// o participante do doc real NÃO tem nome (o save stripa) — só uid: é isso que
// impede o _sideBelongsToUser de resolver e joga tudo na comparação de string.
const htmlNomeVelho = renderComUsuario(tM, { uid: puids[0], displayName: players[0] });
ok(/SEU GRUPO/i.test(htmlNomeVelho), 'controle: com o nome do sorteio, o grupo é reconhecido');

const htmlRenomeado = renderComUsuario(tM, { uid: puids[0], displayName: 'Nome Trocado Depois' });
ok(/SEU GRUPO/i.test(htmlRenomeado),
  'quem TROCOU o displayName continua sendo reconhecido no próprio grupo (casa por uid, não por rótulo)');
// v1.8.65: a asserção casava o MARKUP (`Combinar<br>jogos`) e não o invariante.
// O chip mudou de layout de propósito (pedido do dono, print de 14/ago): o badge
// de propostas era irmão solto dentro do botão inline-flex e ALARGAVA o chip,
// empurrando o "editar" do grupo de whats — virou pilha alinhada à esquerda com
// o badge na linha de baixo, e o <br> saiu. O invariante desta asserção — quem
// trocou o nome NÃO perde o "Propor datas" — segue travado, agora casando pela
// AÇÃO única do chip (_schOpenGroup) + o rótulo, que sobrevivem a layout novo.
ok(/_schOpenGroup/.test(htmlRenomeado) && /Propor/.test(htmlRenomeado),
  'quem trocou o nome NÃO perde o "Propor datas"');
ok(/Criar grupo|de whats de jogo/i.test(htmlRenomeado),
  'quem trocou o nome NÃO perde o botão do grupo de whats');

// e o inverso continua valendo: quem não é do grupo segue de fora
const htmlEstranho = renderComUsuario(tM, { uid: 'uid-que-nao-joga', displayName: 'Estranho' });
ok(!/SEU GRUPO/i.test(htmlEstranho), 'quem não é do grupo continua sem "SEU GRUPO" (o uid não abre porta a estranho)');

// ─── cenário 4: FIAÇÃO — o que não pode sumir do código ───────────────────────
const braket = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'bracket.js'), 'utf8');
/* 2.2.80: a chamada passou a levar um 3º argumento — o aviso de que a TELA não tem cabeçalho
 * de grupo (tela inicial), pra o chip de Rei/Rainha não sumir lá. A fiação é a mesma; o que se
 * guarda aqui é que ela CONTINUA existindo. */
ok(/_cardFooterChips\s*\(\s*t\s*,\s*m\s*[,)]/.test(braket),
  'renderMatchCard continua chamando _cardFooterChips (o rodapé dos dois chips)');
ok(/_cardFooterChips\(t, m, \{ semCabecalhoDeGrupo:/.test(braket),
  'e diz ao chip se a tela tem (ou não) cabeçalho de grupo pra carregá-lo');
ok(/_schCardChip/.test(braket) && /_waGrpCardChip/.test(braket),
  'o rodapé do card continua montando OS DOIS chips (nunca só um)');
ok(/_schGroupChip/.test(braket) && /_waGrpGroupChip/.test(braket),
  'o cabeçalho de grupo continua montando OS DOIS chips');

const wa = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'wa-group.js'), 'utf8');
ok(/window\._schPodePrepararJogo\s*\(/.test(wa),
  'wa-group usa o gate antecipado do schedule-poll — FONTE ÚNICA, não reimplementa');
ok(/window\._schUserIsPlayer\s*\(/.test(wa),
  'wa-group usa o "sou jogador?" do schedule-poll — mesma régua do irmão');

const sch = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'schedule-poll.js'), 'utf8');
ok(/window\._schPodePrepararJogo\s*=/.test(sch) && /window\._schUserIsPlayer\s*=/.test(sch),
  'schedule-poll continua EXPONDO o gate (sem isso o wa-group cai calado e os dois botões somem juntos)');

// os dois scripts precisam continuar carregados na página — script fora do
// index.html = função indefinida = chip some SEM erro (o call site é guardado).
const idx = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
ok(/js\/views\/schedule-poll\.js/.test(idx), 'schedule-poll.js continua no index.html');
ok(/js\/views\/wa-group\.js/.test(idx), 'wa-group.js continua no index.html');

console.log(`  ${pass} ok, ${fail} falhas`);
process.exit(fail ? 1 : 0);
