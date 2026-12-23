/* O contrato de identidade tipado precisa decidir os mesmos slots que o adaptador legado
 * e o motor de sorteio. Ele não conhece tela nem Firestore: só transforma a estrutura
 * persistida em identidade canônica. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (condition, message) => { if (condition) pass += 1; else { fail += 1; console.error('  ✗', message); } };

console.log('──── domínio tipado de identidade de participante ────');
try {
  execFileSync(process.execPath, ['scripts/build-domain.js', '--check'], { cwd: ROOT, stdio: 'pipe' });
  ok(true, '① JavaScript servido corresponde às fontes TypeScript');
} catch (error) {
  ok(false, '① domínio gerado diverge: ' + String(error.stderr || error.message));
}

const source = fs.readFileSync(path.join(ROOT, 'src/domain/participant-identity.ts'), 'utf8');
const implementation = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
ok(!/\bwindow\b|\bdocument\b|Firestore/.test(implementation),
  '② contrato não depende de browser, DOM ou Firestore');

const domain = require(path.join(ROOT, 'js/domain/participant-identity.js'));
ok(domain.participantUids({ uid: 'ana', p1Uid: 'bia', p2Uid: 'ana', participants: [{ uid: 'caio' }, { uid: 'bia' }] }).join(',') === 'ana,bia,caio',
  '③ UIDs são únicos e preservam a ordem dos slots');
ok(domain.participantUids({ p1Uid: 'u1', p2Uid: 'u2' }).join(',') === 'u1,u2',
  '④ dupla só-uid mantém as duas identidades');
ok(domain.participantUids({ name: 'Convidada sem conta' }).length === 0,
  '⑤ nome sem conta não finge ser UID');
ok(domain.entryTeamMembers({ p1Uid: 'u1', p2Uid: 'u2' }).join(',') === 'u1,u2',
  '⑥ dupla só-uid é reconhecida estruturalmente');
ok(domain.entryTeamMembers({ displayName: 'Ana / Bia' }) === null,
  '⑦ barra no nome não inventa uma dupla');
ok(domain.entryTeamMembers({ participants: [{ displayName: 'Ana' }, { name: 'Bia' }] }).join(',') === 'Ana,Bia',
  '⑧ entrada composta preserva a ordem de apresentação');
ok(domain.entryTeamMembers({ participants: ['Ana', { name: 'Bia' }] }).join(',') === 'Ana,Bia',
  '⑨ entrada composta legada em texto continua legível');
ok(domain.entryIdentityKey({ uid: 'ana', email: 'ana@antigo.test', displayName: 'Ana' }) === 'uid:ana',
  '⑩ identidade de conta ignora e-mail e nome de apresentação');
ok(domain.entryIdentityKey({ p1Uid: 'ana', p2ManualId: 'guest-7', p2Name: 'Convidada' }) === 'team:manual:guest-7|uid:ana',
  '⑪ dupla preserva UID e ID manual dos dois membros');
ok(domain.entryIdentityKey({ manualParticipantId: 'ana', displayName: 'Ana' }) !== domain.entryIdentityKey({ uid: 'ana', displayName: 'Ana' }),
  '⑫ UID e participante manual com o mesmo texto não colidem');
ok(domain.participantIdentityKeys({ p1Uid: 'ana', p2ManualId: 'guest-7', p2Name: 'Convidada' }).join(',') === 'manual:guest-7,uid:ana',
  '⑬ contadores recebem uma chave por pessoa da dupla');
ok(domain.entryIdentityKey({ p1Uid: 'ana', p2Uid: 'bia' }) === domain.entryIdentityKey({ p1Uid: 'bia', p2Uid: 'ana' }),
  '⑬a chave de dupla é independente da ordem dos slots');
ok(domain.entryIdentityKey({ p1Uid: 'ana' }) === 'uid:ana' && domain.entryIdentityKey({}) === '',
  '⑬b chave de entrada trata dupla parcial e entrada vazia sem inventar identidade');
const legacyHomonyms = {
  participants: [
    { displayName: 'Ana sem cadastro' },
    { displayName: 'Ana sem cadastro' }
  ]
};
ok(domain.participantSlots(legacyHomonyms).length === 2 &&
  domain.participantIdentityKeys(legacyHomonyms).length === 0 &&
  domain.entryIdentityKey(legacyHomonyms) === '',
  '⑬c homônimos legados sem ID permanecem duas vagas, mas nunca viram identidade');
ok(domain.participantIdentityKeys({
  participants: [
    { manualParticipantId: 'manual-a', displayName: 'Ana' },
    { manualParticipantId: 'manual-b', displayName: 'Ana' }
  ]
}).join(',') === 'manual:manual-a,manual:manual-b',
  '⑬d homônimos manuais permanecem distinguíveis pelos IDs do torneio');
const samePersonTeam = { team1:['Roberta Lima','Roberta Lima'], team1Uids:['roberta-uid',null],
  team1SlotIds:['uid:roberta-uid','manual:roberta-typed'],
  team2:['Ana','Katia'], team2Uids:['ana-uid','katia-uid'] };
ok(domain.duplicatePersonInMatch(samePersonTeam)?.kind === 'name',
  '⑬e bloqueia conta e convidada digitada com o mesmo nome dentro da dupla');
ok(domain.duplicatePersonInMatch({ team1:['Lucas','Flavia'],team1Uids:['lucas-uid','flavia-uid'],
  team2:['Roberta','Roberta'],team2Uids:['roberta-uid','roberta-uid'] })?.kind === 'uid',
  '⑬f bloqueia o mesmo UID repetido em slots de duplas adversárias');
ok(domain.duplicatePersonInMatch({team1:['Lucas','Flavia'],team1Uids:['lucas','flavia'],
  team2:['Ana','Katia'],team2Uids:['ana','katia']}) === null,
  '⑬g aceita confronto com quatro identidades distintas');
ok(domain.duplicatePersonInMatch({team1:['Lucas','Flavia'],team1Uids:['lucas','flavia'],
  team2:['Lucas','Katia'],team2Uids:['other-lucas','katia']}) === null,
  '⑬h preserva dois atletas cadastrados distintos que são homônimos');
ok(domain.duplicatePersonInMatch({team1:['Lucas','Flavia'],team1Uids:['lucas','flavia'],
  team2:['Lucas','Katia'],team2Uids:[null,'katia'],team2SlotIds:['manual:typed-lucas','uid:katia']})?.kind === 'name',
  '⑬h2 bloqueia conta contra convidado digitado de mesmo nome');
ok(domain.duplicatePersonInMatch({isBye:true,team1:['Ana','Ana']}) === null,
  '⑬i bye não é confronto de pessoas');
ok(domain.duplicatePersonInMatch({p1:'TBD',p2:'TBD'}) === null,
  '⑬j vagas futuras sem atleta não são falso positivo');

const browser = { window: null }; browser.window = browser; vm.createContext(browser);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/domain/participant-identity.js'), 'utf8'), browser);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/views/identity-core.js'), 'utf8'), browser);
ok(browser._participantUids({ uid: 'ana', p1Uid: 'bia', p2Uid: 'ana' }).join(',') === 'ana,bia',
  '⑬ adaptador de browser delega ao domínio tipado');
ok(browser._entryTeamMembers({ p1Uid: 'u1', p2Uid: 'u2' }).join(',') === 'u1,u2',
  '⑭ adaptador de browser preserva a dupla só-uid');
ok(browser._participantEntryKey({ p1Uid: 'u1', p2ManualId: 'm2', p2Name: 'Manual' }) === 'team:manual:m2|uid:u1',
  '⑯ adaptador expõe a mesma chave tipada de entrada');
ok(browser._participantIdentityKeys({ p1Uid: 'u1', p2ManualId: 'm2', p2Name: 'Manual' }).join(',') === 'manual:m2,uid:u1',
  '⑰ adaptador expõe as chaves individuais da dupla');
ok(browser._participantEntryKey({ displayName: 'Ana sem cadastro' }) === '' &&
  browser._participantIdentityKeys({ displayName: 'Ana sem cadastro' }).length === 0,
  '⑰a adaptador não devolve nome legado como chave de decisão');
const duoA = { displayName: 'Ana / Bia', p1Uid: 'ana-1', p2Uid: 'bia-1' };
const duoB = { displayName: 'Ana / Bia', p1Uid: 'ana-2', p2Uid: 'bia-2' };
const origins = {};
browser._setTeamOrigin(origins, duoA, 'formada');
browser._setTeamOrigin(origins, duoB, 'sorteada');
ok(browser._teamOriginKey(duoA) !== browser._teamOriginKey(duoB) &&
  browser._getTeamOrigin(origins, duoA) === 'formada' && browser._getTeamOrigin(origins, duoB) === 'sorteada',
  '⑱ duplas homônimas guardam origens separadas pela identidade estrutural');
ok(browser._getTeamOrigin({ 'Ana / Bia': 'inscrita' }, duoA) === 'inscrita',
  '⑲ documentos legados por rótulo continuam legíveis durante a migração');

const consentDrawView = fs.readFileSync(path.join(ROOT, 'js/views/tournaments-draw.js'), 'utf8');
ok(/_setTeamOriginOf\(t\.teamOrigins, d, 'formada'\)/.test(consentDrawView),
  '⑲a formação consentida usa a ponte canônica de origem da dupla, com a mesma chave do sorteio');

const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
ok(index.indexOf('js/domain/participant-identity.js') < index.indexOf('js/views/identity-core.js'),
  '⑳ domínio carrega antes do adaptador clássico');
const draw = fs.readFileSync(path.join(ROOT, 'functions-autodraw', 'draw-core.js'), 'utf8');
ok(draw.indexOf("participant-identity.js") < draw.indexOf("require('./vendor/identity-core.js')"),
  '㉑ motor de sorteio carrega o mesmo domínio antes do adaptador');
const engine = require(path.join(ROOT, 'functions-autodraw', 'draw-core.js'));
ok(engine._window.ScoreplaceParticipantIdentity && engine._window._participantUids({ uid: 'a', p1Uid: 'b', p2Uid: 'a' }).join(',') === 'a,b',
  '㉒ motor executa o contrato tipado, não uma cópia própria');
const drawServer = fs.readFileSync(path.join(ROOT, 'functions-autodraw', 'index.js'), 'utf8');
const drawRound = drawServer.slice(drawServer.indexOf('exports.drawRound = onCall'), drawServer.indexOf('exports.closeRound = onCall'));
ok(drawRound.includes('_assertUniquePeopleInDraw(t);') && drawServer.includes('core.duplicatePersonInMatch(match)'),
  '㉒a drawRound server-side valida todas as posições antes de persistir');

const tournamentsView = fs.readFileSync(path.join(ROOT, 'js/views/tournaments.js'), 'utf8');
ok(/window\._participantEntryKey\(p\)/.test(tournamentsView) &&
  /p\.manualParticipantId/.test(tournamentsView) &&
  /p\.p1ManualId/.test(tournamentsView),
  '㉓ card, arraste e desfazer de dupla preservam UID e manualParticipantId antes de nome legado');
const identityAdapter = fs.readFileSync(path.join(ROOT, 'js/views/identity-core.js'), 'utf8');
const drawView = fs.readFileSync(path.join(ROOT, 'js/views/tournaments-draw.js'), 'utf8');
const participantsView = fs.readFileSync(path.join(ROOT, 'js/views/participants.js'), 'utf8');
ok(!/legacy-name:/.test(source) && !/legacy-name:/.test(identityAdapter) &&
  !/legacy-name:/.test(tournamentsView) && !/legacy-name:/.test(drawView),
  '㉓a nenhum caminho ativo transforma nome legado em identidade');
ok(/ctx\.lateJoin\.canPair && _lateDragKey/.test(participantsView) &&
  !/manualParticipantId\)\) \|\| pName/.test(participantsView),
  '㉓b pareamento tardio não inicia mutação com nome legado sem ID');
ok(/var _dragIdentity = uid \|\| \(typeof p === 'object' && p\.manualParticipantId\) \|\| ''/.test(tournamentsView) &&
  /draggable && _canPairDrag && _dragIdentity/.test(tournamentsView) &&
  !/var _dragIdentity =[^\n]*\|\| nm/.test(tournamentsView),
  '㉓c card geral só inicia pareamento com UID ou manualParticipantId');
ok(/var _m1Id = \(p && \(p\.p1Uid \|\| p\.p1ManualId\)\) \|\| ''/.test(tournamentsView) &&
  /var _m2Id = \(p && \(p\.p2Uid \|\| p\.p2ManualId\)\) \|\| ''/.test(tournamentsView) &&
  /!draggable && isOrg && _m1Id && _m2Id/.test(tournamentsView),
  '㉓d desfazer dupla exige a identidade estrutural dos dois membros');
const drawPairView = fs.readFileSync(path.join(ROOT, 'js/views/tournaments-draw.js'), 'utf8');
const enrollmentReportView = fs.readFileSync(path.join(ROOT, 'js/views/tournaments-enrollment-report.js'), 'utf8');
ok(/sourceManualParticipantId: opts\.sourceManualParticipantId/.test(drawPairView) &&
  /var findEntry = function\(uid, manualParticipantId\)/.test(drawPairView) &&
  !/return arr\.find\(function\(p\) \{ var n = typeof p === 'string'/.test(drawPairView),
  '㉓e arraste de dupla resolve UID ou ID manual, nunca o nome exibido');
ok(/var id1 = pair\[0\]\.uid \|\| pair\[0\]\.manualId \|\| ''/.test(enrollmentReportView) &&
  /var id2 = pair\[1\]\.uid \|\| pair\[1\]\.manualId \|\| ''/.test(enrollmentReportView),
  '㉓f análise também não desfaz dupla por nome legado');
const mainFunctions = fs.readFileSync(path.join(ROOT, 'functions/index.js'), 'utf8');
ok(/os dois IDs de participante são obrigatórios; nome não é identidade/.test(mainFunctions),
  '㉓g Functions recusam formar ou desfazer dupla sem identidade estrutural');

const participantCards = fs.readFileSync(path.join(ROOT, 'js/views/participants.js'), 'utf8');
ok(/!p\.p1ManualId && !p\.p2ManualId/.test(participantCards) &&
  !/\|\| p\.email \|\| _T\('participants\.participant'/.test(participantCards),
  '㉔ card individual não confunde dupla manual com solo nem expõe e-mail como nome');

const authView = fs.readFileSync(path.join(ROOT, 'js/views/auth.js'), 'utf8');
const createTournament = fs.readFileSync(path.join(ROOT, 'js/views/create-tournament.js'), 'utf8');
const functionsIndex = fs.readFileSync(path.join(ROOT, 'functions-autodraw/index.js'), 'utf8');
ok(!/currentUser\.uid \|\| currentUser\.email/.test(authView) &&
  !/currentUser\.displayName \|\| window\.AppStore\.currentUser\.email/.test(createTournament) &&
  !/actor\.name \|\| actor\.email/.test(functionsIndex),
  '㉕ convite, criação e notificações não usam e-mail como identidade ou nome persistido');

const store = fs.readFileSync(path.join(ROOT, 'js/store.js'), 'utf8');
ok(/startRealtimeListener\(\)/.test(authView) && /startRealtimeListener\(\)\s*\{/.test(store) &&
  /where\('memberUids', 'array-contains', _uid\)/.test(store),
  '㉖ ouvinte de torneios recebe e consulta exclusivamente UID');

const pNameBody = store.slice(store.indexOf('window._pName = function'), store.indexOf('// POOL DE STANDBY CANÔNICO'));
const entryNameBody = store.slice(store.indexOf('window._entryDisplayName = function'), store.indexOf('// ── SANITIZADOR DE IDENTIDADE'));
const serverEntryNameBody = draw.slice(draw.indexOf('g.window._entryDisplayName'), draw.indexOf('// _pName do servidor'));
ok(!/\.email\b|\.phone\b/.test(pNameBody) && !/\.email\b|\.phone\b/.test(entryNameBody) &&
  !/\.email\b|\.phone\b/.test(serverEntryNameBody),
  '㉗ resolvedores centrais não promovem e-mail ou telefone a nome de participante');

const createFunction = fs.readFileSync(path.join(ROOT, 'functions-autodraw/tournament-create.js'), 'utf8');
ok(!/organizerName\s*:/.test(createFunction) &&
  /'organizerName'/.test(functionsIndex),
  '㉘ criação não congela o nome do organizador e a fronteira de escrita remove o legado');

console.log(fail ? ('  ' + fail + ' FALHA(S), ' + pass + ' ok') : ('  ✓ ' + pass + ' asserções'));
process.exit(fail ? 1 : 0);
