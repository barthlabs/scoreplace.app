/* O SLOT SE DECIDE POR UID — NO RENDER E NA SUBSTITUIÇÃO (2.0.56)
 * node tests/slot-se-decide-por-uid.test.js
 *
 * Dois defeitos MEDIDOS em produção no Confra (24/ago/2026), o mesmo cânone violado
 * em duas pontas ("nada por nome. tudo por uid a menos que seja digitado sem uid"):
 *
 * (1) RENDER — _slotUidsPositional (bracket-logic) inferia posição de um array
 *     FILTRADO: uid null no MEIO do time (Jogador X + parceira com conta) fazia o uid
 *     da parceira deslizar pra posição do fantasma → o card desenhava
 *     "Ana Ribeiro / Ana Ribeiro" (E2).
 * (2) SUBSTITUIÇÃO — _rewriteSlot (liga-substitution) casava o slot por NOME GRAVADO;
 *     rótulo envelhecido ("Denise Mamesso" com o uid da Carol) não casava e o W.O.
 *     Carol→Karla trocou a classificação DEIXANDO OS JOGOS PRA TRÁS (Grupo A).
 *     Regra do dono: "sempre deve substituir na classificacao e nos jogos se eles
 *     ainda nao aconteceram."
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.error('  ✗', m); } }
function sec(fn) { try { fn(); } catch (e) { fail++; console.error('  ✗ seção estourou:', e && e.message); } }

// ── 1. render: buraco de uid no MEIO do time preserva a POSIÇÃO ─────────────
sec(function () {
  const H = require(path.join(ROOT, 'tests', 'render-harness'));
  const W = H.sandbox;
  const fn = W.window._slotUidsPositional;
  ok(typeof fn === 'function', 'falta _slotUidsPositional');
  const m = {
    team1: ['Jogador X', 'Ana R'], team1Uids: [null, 'uid_ana'],
    team2: ['Paula V', 'Andreya N'], team2Uids: ['uid_paula', 'uid_and'],
    p1: 'Jogador X / Ana R', p2: 'Paula V / Andreya N', isMonarch: true,
  };
  const t = { id: 'tx', participants: [], matches: [m] };
  const u1 = fn(m, 'p1', t);
  ok(Array.isArray(u1) && u1.length === 2, 'p1 devia ter 2 posições, veio ' + JSON.stringify(u1));
  ok(!u1[0], 'posição do Jogador X (uid null) tem que ficar VAZIA — veio ' + JSON.stringify(u1[0]));
  ok(u1[1] === 'uid_ana', 'o uid da parceira tem que ficar NA POSIÇÃO DELA — veio ' + JSON.stringify(u1));
  // e o lado sem buraco continua intacto
  const u2 = fn(m, 'p2', t);
  ok(JSON.stringify(u2) === JSON.stringify(['uid_paula', 'uid_and']), 'p2 (sem buraco) não podia mudar: ' + JSON.stringify(u2));
});

// ── 1b. identidade manual explícita bloqueia recuperação pelo nome ─────────
sec(function () {
  const W = require(path.join(ROOT, 'tests', 'render-harness')).sandbox;
  const win = W.window;
  const uid = 'uid_roberta_cadastrada';
  const nome = 'Roberta Lima';
  const uidHomônima = 'uid_roberta_terceira';
  const buildNameToUid = win._buildNameToUid;
  const t = { id: 'misto', participants: [
    { uid: uid, displayName: nome, name: nome },
    { uid: uidHomônima, displayName: nome, name: nome }
  ] };
  // Mesmo que a recuperação por rótulo aponte para outra conta homônima,
  // posições declaradas por UID/manual têm precedência e não se deslocam.
  win._buildNameToUid = () => ({ [nome]: uidHomônima });
  win._nameForUid = (u) => u === uid ? nome : '';
  win._displayNameForUid = (u, fallback) => u === uid ? nome : fallback;
  const slots = (m, side, tournament = t) => win._slotUidsPositional(m, side, tournament);

  // Estrutura real de pair-core: manual ID impede que o nome colidente seja usado como UID.
  const pairReal = {
    p1: nome + ' / ' + nome, team1: [nome, nome],
    team1Obj: { p1Name: nome, p1Uid: uid, p2Name: nome, p2ManualId: 'manual-digitada' }
  };
  const idsReal = slots(pairReal, 'p1');
  ok(idsReal[0] === uid && idsReal[1] === '', 'par cadastrado + digitado conserva UID explícito e não cola a conta homônima na vaga manual: ' + JSON.stringify(idsReal));
  const htmlReal = String(win._teamAvatarHtml(pairReal.p1, null, t, idsReal, pairReal, 'p1') || '');
  ok((htmlReal.match(/data-uid-photo="uid_roberta_cadastrada"/g) || []).length === 1 &&
      !htmlReal.includes(uidHomônima) &&
      (htmlReal.match(/data-player-name="Roberta Lima"/g) || []).length === 1 &&
      (htmlReal.match(/data-player-name=""/g) || []).length === 1 &&
      htmlReal.includes('Nome não carregado') &&
      !htmlReal.includes('data-bracket-presence-action') &&
      !htmlReal.includes('data-name="Nome não carregado"'),
    'sem o registro manual, rótulo neutro é visual apenas e não vira nome/chave de ação ou presença');
  const organizerBefore = win._souOrganizador;
  win._souOrganizador = () => true;
  const htmlRealOperational = String(win._teamAvatarHtml(pairReal.p1, null, t, idsReal, pairReal, 'p1', true, true) || '');
  ok((htmlRealOperational.match(/data-bracket-presence-action/g) || []).length === 1,
    'com presença habilitada, só a atleta resolvida recebe ação de presença');
  ok((htmlRealOperational.match(/data-athlete-edit-slot="1"/g) || []).length === 2,
    'o organizador mantém ação de edição sem promover o nome neutro a identidade');
  ok(htmlRealOperational.includes('data-manual-id="manual-digitada"') &&
      htmlRealOperational.includes('data-name=""') &&
      !htmlRealOperational.includes('data-name="Nome não carregado"'),
    'a edição do slot manual preserva seu ID e envia nome vazio enquanto a pessoa não resolve');
  win._souOrganizador = organizerBefore;

  const homonymNotInMatchTournament = { id:'manual-vs-unrelated-homonym', participants:[
    { uid:uidHomônima, displayName:nome, name:nome }
  ] };
  const homonymNotInMatch = { p1:nome, team1:[nome], team1Uids:[null],
    team1Obj:{ p1Name:nome, p1ManualId:'manual-guest-only-in-match' } };
  const homonymIds = slots(homonymNotInMatch, 'p1', homonymNotInMatchTournament);
  const homonymOrgBefore = win._souOrganizador;
  win._souOrganizador = () => true;
  const homonymCard = String(win._teamAvatarHtml(nome, null, homonymNotInMatchTournament,
    homonymIds, homonymNotInMatch, 'p1', true, true) || '');
  win._souOrganizador = homonymOrgBefore;
  ok(homonymIds[0] === '' && homonymCard.includes('data-player-name="Roberta Lima"') &&
      !homonymCard.includes('data-uid-photo="' + uidHomônima + '"') &&
      !homonymCard.includes('data-contact-uid="' + uidHomônima + '"') &&
      !homonymCard.includes('data-bracket-presence-action') &&
      !homonymCard.includes('data-presence-uid="' + uidHomônima + '"') &&
      homonymCard.includes('data-manual-id="manual-guest-only-in-match"'),
    'convidado manual presente só no jogo não herda foto/contato/presença da conta homônima no elenco');

  // Partida legada pode não carregar p1ManualId, embora a pessoa digitada esteja
  // cadastrada no elenco do torneio. A identidade manual precisa ser resolvida
  // antes de decidir se o avatar oferece presença e se a marca existente aparece.
  const typedRosterMember = { manualParticipantId:'manual-typed-roster',
    displayName:'Convidada Digitada', manualDisplayName:'Convidada Digitada', name:'Convidada Digitada' };
  const typedLegacyMatch = { p1:'Convidada Digitada', team1:['Convidada Digitada'], team1Uids:[null] };
  const typedCheckedInTournament = { id:'typed-presence', participants:[typedRosterMember],
    checkedIn:{ 'manual:manual-typed-roster':Date.now() } };
  const typedOrgBefore = win._souOrganizador;
  win._souOrganizador = () => true;
  const typedPresentCard = String(win._teamAvatarHtml('Convidada Digitada', null,
    typedCheckedInTournament, [''], typedLegacyMatch, 'p1', true, true) || '');
  ok(typedPresentCard.includes('data-bracket-presence-action') &&
      typedPresentCard.includes('data-presence-name="Convidada Digitada"') &&
      /data-bracket-presence-dot[^>]*title="Presente"/.test(typedPresentCard),
    'pessoa digitada única no elenco, sem ID gravado no jogo, mantém botão e estado de presença');
  const typedLegacyNameTournament = { id:'typed-presence-legacy-name', participants:[typedRosterMember],
    checkedIn:{ 'Convidada Digitada':Date.now() } };
  const typedLegacyNameCard = String(win._teamAvatarHtml('Convidada Digitada', null,
    typedLegacyNameTournament, [''], typedLegacyMatch, 'p1', true, true) || '');
  ok(typedLegacyNameCard.includes('data-bracket-presence-action') &&
      /data-bracket-presence-dot[^>]*title="Presente"/.test(typedLegacyNameCard),
    'presença legada gravada só pelo nome continua visível para a pessoa digitada única');

  const doublesSignupMember = { manualParticipantId:'manual-doubles-signup',
    displayName:'Parceira da Inscrição', manualDisplayName:'Parceira da Inscrição', name:'Parceira da Inscrição' };
  const typedDoublesMatch = { p1:'Parceira da Inscrição / Parceira Fixa',
    team1:['Parceira da Inscrição','Parceira Fixa'], team1Uids:[null,null] };
  const doublesSignupTournament = { id:'typed-doubles-signup', participants:[{
    categoryId:'duplas', participants:[doublesSignupMember,
      { uid:'uid-parceira-fixa', displayName:'Parceira Fixa', name:'Parceira Fixa' }]
  }], checkedIn:{ 'Parceira da Inscrição':Date.now() } };
  const doublesSignupCard = String(win._teamAvatarHtml('Parceira da Inscrição / Parceira Fixa', null,
    doublesSignupTournament, ['', 'uid-parceira-fixa'], typedDoublesMatch, 'p1', true, true) || '');
  ok(doublesSignupCard.includes('data-bracket-presence-action') &&
      /data-bracket-presence-dot[^>]*title="(?:Presente|Aguardando presença)"/.test(doublesSignupCard),
    'pessoa digitada dentro de inscrição de dupla mantém botão e presença sem ID manual no jogo');

  const legacyPair = { id:'legacy-manual-pair', participants:[
    { p1ManualId:'m1', p1Name:'Ana', p2ManualId:'m2', p2Name:'Bia' }
  ] };
  const legacyMatch = { p1:'Ana / Bia', team1:['Ana','Bia'], team1Uids:[null,null] };
  const legacyCard = String(win._teamAvatarHtml(legacyMatch.p1, null, legacyPair, ['', ''], legacyMatch, 'p1', true, true) || '');
  ok(legacyCard.includes('data-presence-manual-id="m1"') && legacyCard.includes('data-presence-manual-id="m2"'),
    'dupla manual legada recupera a identidade individual de cada parceiro');

  const duplicateRosterNameTournament = { id:'duplicate-manual-partner', participants:[
    { uid, displayName:nome, name:nome },
    { manualParticipantId:'manual-same-name', displayName:nome, manualDisplayName:nome, name:nome }
  ] };
  const duplicateRosterNameMatch = { p1:nome+' / '+nome, team1:[nome,nome],
    team1Uids:[uid,null], team1Obj:{ p1Name:nome, p1Uid:uid, p2Name:nome, p2ManualId:'manual-same-name' } };
  const duplicateRosterNameIds = slots(duplicateRosterNameMatch, 'p1', duplicateRosterNameTournament);
  const duplicateRosterCard = String(win._teamAvatarHtml(duplicateRosterNameMatch.p1, null,
    duplicateRosterNameTournament, duplicateRosterNameIds, duplicateRosterNameMatch, 'p1', true, true) || '');
  ok(duplicateRosterCard.includes('data-presence-manual-id="manual-same-name"') &&
      (duplicateRosterCard.match(/data-bracket-presence-action/g) || []).length === 2 &&
      (duplicateRosterCard.match(/data-uid-photo="uid_roberta_cadastrada"/g) || []).length === 1,
    'homônimos com identidades explícitas preservam ações individuais e não compartilham a conta');

  const reservedMember = { manualParticipantId:'manual-reservation',
    displayName:'Reserva Digitada', manualDisplayName:'Reserva Digitada', name:'Reserva Digitada' };
  const reservationTournament = { id:'typed-reservation', participants:[],
    placeholderReservations:[{ isPlaceholder:true, participant:reservedMember,
      participants:[reservedMember] }], checkedIn:{ 'Reserva Digitada':Date.now() } };
  const reservationMatch = { p1:'Reserva Digitada', team1:['Reserva Digitada'], team1Uids:[null] };
  const reservationCard = String(win._teamAvatarHtml('Reserva Digitada', null,
    reservationTournament, [''], reservationMatch, 'p1', true, true) || '');
  ok(reservationCard.includes('data-bracket-presence-action') &&
      /data-bracket-presence-dot[^>]*title="(?:Presente|Aguardando presença)"/.test(reservationCard),
    'pessoa digitada em placeholderReservations mantém botão e presença sem ID manual no jogo');
  win._souOrganizador = typedOrgBefore;

  // Mesma dupla invertida: o participante digitado pode ocupar p1.
  const invertida = { p1: nome + ' / ' + nome, team1: [nome, nome],
    team1Obj: { p1Name: nome, p1ManualId: 'manual-p1', p2Name: nome, p2Uid: uid } };
  const idsInvertida = slots(invertida, 'p1');
  ok(idsInvertida[0] === '' && idsInvertida[1] === uid, 'inverter a ordem não move o UID para a vaga digitada: ' + JSON.stringify(idsInvertida));

  // Slot ID manual sem p*ManualId: a chave posicional também bloqueia a cura.
  const porSlotId = { p1: nome + ' / ' + nome, team1: [nome, nome], team1Uids: [uid, ''],
    team1SlotIds: ['uid:' + uid, 'manual:manual-slot'] };
  const idsSlotId = slots(porSlotId, 'p1');
  ok(idsSlotId[0] === uid && idsSlotId[1] === '', 'manual:<id> impede inferência no array paralelo: ' + JSON.stringify(idsSlotId));

  // A variante com obj.participants usa as mesmas posições do slot ID.
  const participantsObj = { p1: nome + ' / ' + nome,
    team1Obj: { participants: [{ uid: uid, displayName: nome }, { displayName: nome }] },
    team1SlotIds: ['uid:' + uid, 'manual:manual-participant'] };
  const idsParticipants = slots(participantsObj, 'p1');
  ok(idsParticipants[0] === uid && idsParticipants[1] === '', 'obj.participants respeita manual:<id>: ' + JSON.stringify(idsParticipants));

  // Fallback sem team*Obj: a máscara segue o índice do split, sem compactar.
  const fallback = { p1: nome + ' / ' + nome, p1Uid: uid,
    team1SlotIds: ['uid:' + uid, 'manual:manual-fallback'] };
  const idsFallback = slots(fallback, 'p1');
  ok(idsFallback[0] === uid && idsFallback[1] === '', 'fallback por rótulo não cola os dois nomes na mesma conta: ' + JSON.stringify(idsFallback));

  // Regressão real: conta cadastrada + pessoa digitada com o mesmo nome, em
  // jogo legado sem team*SlotIds nem manualId no objeto da dupla.
  const mixedTournament = { id: 'misto-digitado', updatedAt: 'v1', participants: [
    { uid, displayName: nome, name: nome },
    { manualParticipantId: 'manual-digitada', displayName: nome, name: nome }
  ] };
  win._buildNameToUid = buildNameToUid;
  const mixed = { p1: nome + ' / ' + nome, team1: [nome, nome], team1Uids: [uid, null] };
  const mixedIds = slots(mixed, 'p1', mixedTournament);
  const mixedMap = buildNameToUid(mixedTournament);
  ok(mixedIds[0] === uid && mixedIds[1] === '',
    '⛔ cadastrado + digitado homônimos sem slot ID não colapsam no UID da conta: ' + JSON.stringify(mixedIds));
  ok(mixedMap.__memberNameCounts[nome.toLocaleLowerCase()] === 2,
    'mapa de UID prepara a contagem de homônimos uma vez para os slots do card');
  const rosterAmbiguousSingle = { p1: nome, team1: [nome], team1Uids: [null] };
  ok(slots(rosterAmbiguousSingle, 'p1', mixedTournament)[0] === '',
    'homônimo no elenco bloqueia inferência mesmo quando o lado atual tem um único rótulo');
  const mixedHtml = String(win._teamAvatarHtml(mixed.p1, null, mixedTournament, mixedIds, mixed, 'p1') || '');
  ok((mixedHtml.match(new RegExp('data-uid-photo="' + uid + '"', 'g')) || []).length === 1 &&
      (mixedHtml.match(/data-player-name="Roberta Lima"/g) || []).length === 2,
    'card do par homônimo hidrata só a conta e mantém duas linhas de pessoa');

  // Caminho compartilhado pela dashboard (Novidades/Últimos resultados) e pela
  // tela do torneio: o slot manual resolve pelo ID estável, não pelo rótulo
  // antigo da partida, que pode ter sido copiado do nome da conta parceira.
  const dashboardTournament = { id: 'dashboard-misto', participants: [
    { uid, displayName: nome, name: nome },
    { manualParticipantId: 'manual-parceira-real', displayName: 'Parceira Digitada',
      manualDisplayName: 'Parceira Digitada', name: 'Parceira Digitada' },
    { manualParticipantId:'manual-adversaria-a', displayName:'Adversária A', name:'Adversária A' },
    { manualParticipantId:'manual-adversaria-b', displayName:'Adversária B', name:'Adversária B' }
  ], matches: [] };
  const dashboardMatch = {
    id: 'dashboard-match-1', p1: nome + ' / ' + nome, p2: 'Adversária A / Adversária B',
    team1: [nome, nome], team2: ['Adversária A', 'Adversária B'],
    team1Uids: [uid, null], team2Uids: [null, null],
    team1Obj: { p1Name: nome, p1Uid: uid, p2Name: nome, p2ManualId: 'manual-parceira-real' },
    team2Obj: { p1Name: 'Adversária A', p1ManualId: 'manual-adversaria-a',
      p2Name: 'Adversária B', p2ManualId: 'manual-adversaria-b' },
    scoreP1: 6, scoreP2: 4, winner: 'p1'
  };
  dashboardTournament.matches.push(dashboardMatch);
  const priorTournaments = win.AppStore.tournaments;
  win.AppStore.tournaments = (Array.isArray(priorTournaments) ? priorTournaments : []).concat(dashboardTournament);
  const dashboardCard = String(win.renderMatchCard(dashboardMatch, false, dashboardTournament.id, 1,
    false, null, { readOnly: true, dashConsensus: true }) || '');
  ok((dashboardCard.match(/data-player-name="Roberta Lima"/g) || []).length === 1 &&
      (dashboardCard.match(/data-player-name="Parceira Digitada"/g) || []).length === 1 &&
      (dashboardCard.match(/data-player-name="Adversária A"/g) || []).length === 1 &&
      (dashboardCard.match(/data-player-name="Adversária B"/g) || []).length === 1,
    'card usado pela dashboard e pela chave mostra os quatro atletas, sem duplicar nem omitir parceiros');
  const dashboardReverse = Object.assign({}, dashboardMatch, {
    id: 'dashboard-match-reverse', p1: nome + ' / ' + nome,
    team1Uids: [null, uid],
    team1Obj: { p1Name: nome, p1ManualId: 'manual-parceira-real', p2Name: nome, p2Uid: uid }
  });
  const dashboardReverseCard = String(win.renderMatchCard(dashboardReverse, false, dashboardTournament.id, 2,
    false, null, { readOnly: true, dashConsensus: true }) || '');
  ok((dashboardReverseCard.match(/data-player-name="Roberta Lima"/g) || []).length === 1 &&
      (dashboardReverseCard.match(/data-player-name="Parceira Digitada"/g) || []).length === 1,
    'o mesmo componente da dashboard respeita o nome manual real quando os slots vêm em ordem inversa');
  dashboardTournament.participants = [{ uid, displayName:nome, name:nome }];
  dashboardTournament.participants.push({ manualParticipantId:'manual-parceira-real', displayName:'Parceira Digitada',
    manualDisplayName:'Parceira Digitada', name:'Parceira Digitada' });
  dashboardTournament.placeholderReservations = [{ isPlaceholder:true,
    manualParticipantId:'manual-parceira-reservada', displayName:'Parceira Reservada', name:'Parceira Reservada' }];
  const reservedManual = Object.assign({}, dashboardMatch, { id:'dashboard-match-reserved-manual',
    team1Obj:{ p1Name:nome, p1Uid:uid, p2Name:nome, p2ManualId:'manual-parceira-reservada' } });
  const reservedManualCard = String(win.renderMatchCard(reservedManual, false, dashboardTournament.id, 3,
    false, null, { readOnly:true, dashConsensus:true }) || '');
  ok((reservedManualCard.match(/data-player-name="Roberta Lima"/g) || []).length === 1 &&
      (reservedManualCard.match(/data-player-name="Parceira Reservada"/g) || []).length === 1,
    'parceira manual é resolvida também pelo ID estável da reserva de vaga');
  const linkedAccount = Object.assign({}, dashboardMatch, { id:'dashboard-match-linked-account',
    team1Obj:{ p1Name:nome, p1Uid:uid, p1ManualId:'manual-parceira-real', p2Name:'Parceira Digitada', p2ManualId:'manual-parceira-real' },
    team1SlotIds:[uid, 'manual:manual-parceira-real'] });
  const linkedAccountCard = String(win.renderMatchCard(linkedAccount, false, dashboardTournament.id, 4,
    false, null, { readOnly:true, dashConsensus:true }) || '');
  ok((linkedAccountCard.match(/data-player-name="Roberta Lima"/g) || []).length === 1 &&
      (linkedAccountCard.match(/data-player-name="Parceira Digitada"/g) || []).length === 1,
    'UID de conta vinculada prevalece sobre manualParticipantId legado no slot');
  const missingManual = Object.assign({}, dashboardMatch, {
    id: 'dashboard-match-manual-missing',
    team1Obj: { p1Name: nome, p1Uid: uid, p2Name: nome, p2ManualId: 'manual-nao-carregado' }
  });
  const missingManualCard = String(win.renderMatchCard(missingManual, false, dashboardTournament.id, 3,
    false, null, { readOnly: true, dashConsensus: true }) || '');
  ok(!/data-player-name="Roberta Lima"[^>]*>[\s\S]*?data-player-name="Roberta Lima"/.test(missingManualCard),
    'identidade manual não resolvida não reutiliza o nome do parceiro como se fosse a pessoa digitada');

  const disputedMatch = Object.assign({}, dashboardMatch, {
    id: 'dashboard-match-disputed', winner: null, resultAt: null,
    pendingResult: { disputed:true, scoreP1:6, scoreP2:4, proposedByName:'Jogador A',
      disputedByName:'Jogador B', proposedAt:Date.now() }
  });
  const operationalDisputeCard = String(win.renderMatchCard(disputedMatch, false, dashboardTournament.id, 4,
    false, null, { readOnly:true, dashConsensus:true }) || '');
  const dashboardDisputeCard = String(win.renderMatchCard(disputedMatch, false, dashboardTournament.id, 4,
    false, null, { readOnly:true, dashConsensus:true, dashboardPresentation:true }) || '');
  ok(/border:1px solid rgba\(239,68,68,0\.55\)/.test(operationalDisputeCard),
    'card operacional preserva a borda vermelha de uma disputa real');
  ok(!/rgba\(239,68,68/.test(dashboardDisputeCard),
    'o card de histórico da dashboard não carrega borda, glow ou banner operacional vermelho');
  ok(dashboardDisputeCard.includes('Em disputa') && dashboardDisputeCard.includes('data-player-name="Parceira Digitada"'),
    'a dashboard mantém o estado textual e os nomes corretos sem a cor operacional');
  const calledMatch = Object.assign({}, dashboardMatch, { id:'dashboard-match-called', court:'Quadra 1',
    courtCalledAt:Date.now(), winner:null });
  const operationalCalledCard = String(win.renderMatchCard(calledMatch, false, dashboardTournament.id, 5,
    false, null, {}) || '');
  const dashboardCalledCard = String(win.renderMatchCard(calledMatch, false, dashboardTournament.id, 5,
    false, null, { readOnly:true, dashConsensus:true, dashboardPresentation:true }) || '');
  ok(/3px solid #22c55e/.test(operationalCalledCard),
    'a chave operacional conserva o verde de quadra chamada');
  ok(!/3px solid #22c55e/.test(dashboardCalledCard),
    'a dashboard não conserva o verde operacional de quadra chamada');
  const pendingMatch = Object.assign({}, dashboardMatch, { id:'dashboard-match-pending', winner:null,
    pendingResult:{ disputed:false, scoreP1:6, scoreP2:4, proposedByName:'Jogador A', proposedAt:Date.now() } });
  const dashboardPendingCard = String(win.renderMatchCard(pendingMatch, false, dashboardTournament.id, 6,
    false, null, { readOnly:true, dashConsensus:true, dashboardPresentation:true }) || '');
  ok(!dashboardPendingCard.includes('border:1px solid rgba(251,191,36,0.5)') &&
      !dashboardPendingCard.includes('0 0 14px rgba(251,191,36,0.18)'),
    'a dashboard não pinta de amarelo a borda nem o glow operacional de placar pendente');
  win.AppStore.tournaments = priorTournaments;

  const reverse = { p2: nome + ' / ' + nome, team2: [nome, nome], team2Uids: [null, uid] };
  const reverseIds = slots(reverse, 'p2', mixedTournament);
  ok(reverseIds[0] === '' && reverseIds[1] === uid,
    'pessoa digitada no segundo slot permanece distinta da conta cadastrada: ' + JSON.stringify(reverseIds));
  const caseVariant = { p1: nome + ' / roberta lima', team1: [nome, 'roberta lima'], team1Uids: [uid, null] };
  ok(slots(caseVariant, 'p1', mixedTournament)[1] === '',
    'variação de maiúsculas não contorna a ambiguidade no mesmo lado');

  // Convidado representado apenas no jogo também não herda UID do parceiro.
  const gameOnly = { p1: nome + ' / ' + nome, team1: [nome, nome], team1Uids: [uid, null] };
  ok(slots(gameOnly, 'p1', { id: 'so-jogo', participants: [] })[1] === '',
    'nome repetido no mesmo lado bloqueia inferência mesmo sem registro manual no elenco');

  ok(win._memberNameCount(mixedTournament, nome) === 2 && !win._isUniqueMemberName(mixedTournament, nome),
    'conta + convidado manual com mesmo nome são duas identidades');
  mixedTournament.participants[1].displayName = 'Convidada';
  mixedTournament.participants[1].name = 'Convidada';
  ok(win._memberNameCount(mixedTournament, nome) === 1 && win._isUniqueMemberName(mixedTournament, nome),
    'assinatura detecta renomeação in-place sem depender de updatedAt/tamanho');
  ok(win._memberNameCount({ id: 'sem-registro', participants: [] }, nome) === 0,
    'rótulo histórico ausente continua distinto de homônimo');
  const memberNameCount = win._memberNameCount;
  const memberNameCounts = win._memberNameCounts;
  win._memberNameCount = undefined;
  win._memberNameCounts = undefined;
  win._buildNameToUid = () => ({ [nome]: uid });
  const countUnavailable = { p1: nome, team1: [nome], team1Uids: [null] };
  ok(slots(countUnavailable, 'p1', { id: 'sem-contador', participants: [] })[0] === '',
    'sem contador estrutural disponível, recuperação por nome falha fechada');
  win._memberNameCount = memberNameCount;
  win._memberNameCounts = memberNameCounts;
  win._buildNameToUid = buildNameToUid;
  const standbyCollision = { participants: [{ uid, displayName: nome }],
    standbyParticipants: [{ manualParticipantId: 'standby-manual', displayName: nome }] };
  const waitlistCollision = { participants: [{ uid, displayName: nome }],
    waitlist: [{ manualParticipantId: 'waitlist-manual', displayName: nome }] };
  ok(win._memberNameCount(standbyCollision, nome) === 2 && win._memberNameCount(waitlistCollision, nome) === 2,
    'conta + convidado homônimo em reserva ou espera também são ambíguos');

  const bothKnown = { p1: nome + ' / ' + nome, team1: [nome, nome], team1Uids: [uid, uidHomônima] };
  ok(JSON.stringify(slots(bothKnown, 'p1', mixedTournament)) === JSON.stringify([uid, uidHomônima]),
    'nomes iguais não alteram dois UIDs explícitos');
  win._buildNameToUid = () => ({ [nome]: uidHomônima });
});

// ── 2. substituição: slot com RÓTULO VELHO troca pelo UID ───────────────────
sec(function () {
  require(path.join(ROOT, 'functions-autodraw', 'draw-core.js'));
  const win = globalThis.window;
  const P = {
    ue: 'Edu', uf: 'Fê', ub: 'Bru', uc: 'Carol', uk: 'Karla',
  };
  win._nameForUid = (u) => P[u] || '';
  win.AppStore = {
    tournaments: [], currentUser: { uid: 'uid_org', displayName: 'Org' },
    mutate: null, isOrganizer: () => true,
  };
/* ⛔ A PORTA DA PERGUNTA "sou organizador?" MORA NO `store.js`, que este harness não
 * carrega — então ela é fornecida aqui, delegando no mock. Sem isto o arquivo migrado
 * chamaria `undefined` e o teste falharia por falta de infraestrutura, não por defeito.
 * A trava de `porta-unica-do-papel` reprova harness que mocke a regra e esqueça a porta. */
win._souOrganizador = function (t) { return !!(win.AppStore && typeof win.AppStore.isOrganizer === 'function' && win.AppStore.isOrganizer(t)); };

  win._findTournamentById = (id) => (win.AppStore.tournaments.find((x) => String(x.id) === String(id)) || null);
  win._canManagePresence = () => true;
  win.showNotification = () => {};
  win.showAlertDialog = () => {};
  win.showConfirmDialog = (t2, m2, cb) => { if (cb) cb(); };
  win._safeHtml = (s) => String(s == null ? '' : s);
  win._sendUserNotification = () => {};
  win._rerenderBracket = () => {};
  win._genderForUid = () => '';
  win._pName = (e, fb) => (e && e.uid && P[e.uid]) || (e && (e.displayName || e.name)) || fb || '';
  win._participantUids = (e) => (e && e.uid ? [e.uid] : []);
  win._memberUidByName = (tt, nm) => { for (const k of Object.keys(P)) if (P[k] === nm) return k; return ''; };
  win._preloadUserProfiles = () => Promise.resolve();
  win._buildNameToUid = (tt) => {
    const m2 = {};
    ((tt && tt.participants) || []).forEach((p) => { if (p && p.uid && P[p.uid]) m2[P[p.uid]] = p.uid; });
    ((tt && tt.standbyParticipants) || []).forEach((p) => { if (p && p.uid && P[p.uid]) m2[P[p.uid]] = p.uid; });
    return m2;
  };
  globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null };
  win.document = globalThis.document;
  new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'js', 'views', 'liga-substitution.js'), 'utf8'))(win, globalThis.document);

  // Grupo A em miniatura: slot com uid da Carol e RÓTULO VELHO "Denise" — jogos sem placar.
  const jogos = [{
    id: 'j1', isMonarch: true, monarchGroup: 0,
    team1: ['Edu', 'Bru'], team1Uids: ['ue', 'ub'],
    team2: ['Fê', 'Denise'], team2Uids: ['uf', 'uc'],   // uc = Carol; rótulo velho
    p1: 'Edu / Bru', p2: 'Fê / Denise',
    scoreP1: null, scoreP2: null, winner: null,
  }];
  const g = { name: 'R1 Grupo A', players: ['Edu', 'Bru', 'Fê', 'Carol'], playersUids: ['ue', 'ub', 'uf', 'uc'], matches: jogos };
  const t = {
    id: 'ta', format: 'Liga', status: 'active', ligaRoundFormat: 'rei_rainha', woScope: 'individual',
    creatorUid: 'uid_org',
    participants: [{ uid: 'ue' }, { uid: 'ub' }, { uid: 'uf' }, { uid: 'uc', ligaActive: true }],
    standbyParticipants: [{ uid: 'uk', ligaActive: true, addedAt: '2026-08-22T12:00:00.000Z' }],
    waitlist: [],
    rounds: [{ round: 1, roundIndex: 0, status: 'active', monarchGroups: [g], matches: jogos.slice() }],
    matches: [], groups: [],
  };
  win.AppStore.tournaments = [t];
  win._spContextoLiga = () => ({ tournament: t, actor: win.AppStore.currentUser });
  win.AppStore.mutate = (tid, fn2) => { fn2(t); return Promise.resolve(true); };

  win._ligaApplyWo(t.id, 0, 'R1 Grupo A', 'Carol');
  const m = jogos[0];
  ok((m.team2Uids || [])[1] === 'uk', 'o slot da Carol (por UID) devia virar o da Karla: ' + JSON.stringify(m.team2Uids));
  ok(m.team2[1] === 'Karla', 'o NOME do slot devia acompanhar (rótulo velho morre): ' + JSON.stringify(m.team2));
  ok(m.p2 === 'Fê / Karla', 'p2 refeito: ' + m.p2);
  ok(m.team1Uids[0] === 'ue' && m.team1[0] === 'Edu', 'quem não era a Carol não podia mudar');
  ok(g.players[3] === 'Karla' && g.playersUids[3] === 'uk', 'o elenco também troca (classificação)');
});

sec(function () {
  const win = require('./render-harness').sandbox.window;
  const original = win.AppStore.tournaments;
  const organizer = win._souOrganizador;
  const nameForUid = win._nameForUid;
  const uid = 'fixture-account';
  const t = { id:'fixture-replaced-athlete', participants:[
    { uid, name:'Nome do perfil' },
    { manualParticipantId:'reserve-03', name:'Reserva antiga', displayName:'Reserva antiga', isPlaceholder:true }
  ], canonicalRegistrationMigration:{ fingerprint:'fixture',registrationCount:2 } };
  const m = { id:'fixture-game', p1:'Nome gravado da conta / Nome anterior', p2:'Outro time',
    team1:['Nome gravado da conta','Atleta novo'],team1SlotIds:['uid:'+uid,'manual:reserve-03'],team1Uids:[uid,null],
    team2:['Outro time'],team2Uids:[null] };
  try {
    win.AppStore.tournaments = [t];
    win._souOrganizador = () => true;
    win._nameForUid = person => person === uid ? 'Nome do perfil' : '';
    const card = (match) => String(win.renderMatchCard(match,false,t.id,1,false,null,{ readOnly:true }) || '');
    const pending = (match, pendingSub) => String(win._teamAvatarHtml(match.p1,pendingSub,t,[uid,null],match,'p1') || '');
    m.p1 = 'Nome gravado da conta / Reserva antiga';
    ok(win._resolveSideLive(t,m.p1,[uid,null]).includes('Reserva antiga'),
      'a resolução de texto da dupla pode continuar com o rótulo antigo recebido');
    const rendered = card(m);
    ok(rendered.includes('data-player-name="Atleta novo"') && !rendered.includes('data-player-name="Reserva antiga"'),
      'card troca o nome obsoleto da segunda pessoa pelo nome posicional do jogo: ' +
      JSON.stringify(rendered.match(/data-player-name="[^"]*"/g)));
    ok(rendered.includes('data-player-name="Nome do perfil"'),
      'card mantém o nome da conta: ' + JSON.stringify(rendered.match(/data-player-name="[^"]*"/g)));
    ok(pending(m,null).includes('data-name="Atleta novo"'),
      'o lápis oferece a pessoa atual da posição, mesmo antes de atualizar o elenco local');
    ok(pending(m,{ absent:'Atleta novo',invitee:'Substituta pendente' }).includes('aguardando resposta'),
      'o W.O. pendente acompanha a pessoa confirmada naquela vaga');
    ok(card({ ...m,winner:'p1',scoreP1:6,scoreP2:2 }).includes('data-player-name="Atleta novo"'),
      'um jogo concluído mantém o rótulo manual que foi gravado no jogo');
    const duplicated = { ...m,team1:['Nome do perfil','Nome do perfil'] };
    ok(pending(duplicated,null).includes('data-manual-id="reserve-03" data-category="" data-name="Reserva antiga"'),
      'um nome duplicado do parceiro não ocupa a vaga manual');
  } finally {
    win.AppStore.tournaments = original;
    win._souOrganizador = organizer;
    win._nameForUid = nameForUid;
  }
});

console.log('\nslot-se-decide-por-uid: ' + pass + ' ok, ' + fail + ' falhas');
if (fail) process.exit(1);
