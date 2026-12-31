/* CONTENÇÃO DO AVANÇO DE FASE — as Rules REAIS, medidas no emulador.
 *
 * O QUE ESTE TESTE GUARDA: o `allow update` do admin NUNCA teve `hasOnly` — organizador
 * escreve QUALQUER campo do documento do torneio. Enquanto o avanço de fase era do cliente
 * isso era a regra funcionando. Agora que o avanço é da CF (Admin SDK, que passa por fora
 * das regras), um cliente ANTIGO — e o nativo publicado fica versões atrás, sem
 * auto-update — continuava podendo escrever `currentPhaseIndex`, `_phaseMaterialized`,
 * `phaseStartedAt`, `phaseRounds` e `_semPesados` à mão POR CIMA do servidor.
 *
 * ⭐ O MÉTODO: fixture pelo Admin SDK (que ignora regras, então o estado de partida é
 * exatamente o que eu quero medir) e a operação medida por REST com JWT de usuário — que é
 * o caminho do cliente de verdade. Cada cenário no SEU PRÓPRIO DOCUMENTO: a primeira versão
 * de um teste irmão (rules-inscricao-espera) reusou um doc só, as escritas rodaram em
 * sequência, e o estado deixado pela anterior fazia a seguinte cair por outra regra — dava
 * 200 em tudo e "provava" o contrário do que media.
 *
 * ⛔ E CADA NEGATIVO DIZ QUAL BYPASS ELE FECHA. Um 403 sem nome não prova nada: prova que
 * alguma regra recusou, não que a regra CERTA recusou. Por isso o CONTROLE roda a mesma
 * bateria contra as rules SEM a trava — se o negativo não passava antes, ele não é prova.
 *
 * Rodado por: node tests/rules-contencao-avanco-de-fase.test.js
 */
'use strict';
const { execFileSync } = require('child_process');
const { rodarNoEmulador } = require('./emulador');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT_ATUAL = 8106;     // portas livres conferidas antes de escrever o teste
const PORT_CONTROLE = 8107;
const PROJECT = 'demo-scoreplace';

const ORG = 'uid_organizador';
const JOG = 'uid_jogador';
const FORA = 'uid_estranho';
const SERVER_TIME = '__server_timestamp__';

function driver(port) {
  return `
'use strict';
const admin = require(process.env.SP_ADMIN);
const P = '${PROJECT}', H = 'http://127.0.0.1:${port}';
admin.initializeApp({ projectId: P });
const db = admin.firestore();
const ORG = '${ORG}', JOG = '${JOG}', FORA = '${FORA}';
const SERVER_TIME = '${SERVER_TIME}';

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = uid => b64({ alg:'none', typ:'JWT' }) + '.' + b64({
  iss:'https://securetoken.google.com/'+P, aud:P, sub:uid, user_id:uid,
  auth_time: Math.floor(Date.now()/1000), iat: Math.floor(Date.now()/1000),
  exp: Math.floor(Date.now()/1000)+3600, email: uid+'@x.com', email_verified:true,
  firebase:{ identities:{}, sign_in_provider:'google.com' }
}) + '.';
const base = H + '/v1/projects/' + P + '/databases/(default)/documents/';
const commitUrl = H + '/v1/projects/' + P + '/databases/(default)/documents:commit';

/* JS → valor tipado do REST. Escrever \`{stringValue:...}\` à mão num payload de reset com
 * 30 campos é onde se erra em silêncio: um campo com o tipo errado vira "negado" e o teste
 * culparia a regra. */
function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'object') {
    const f = {};
    Object.keys(v).forEach(k => { f[k] = enc(v[k]); });
    return { mapValue: { fields: f } };
  }
  throw new Error('enc: tipo não suportado — ' + typeof v);
}
const campos = o => { const f = {}; Object.keys(o).forEach(k => { f[k] = enc(o[k]); }); return f; };

/* PATCH COM updateMask = set({merge:true}) — só as chaves listadas mudam.
 * PATCH SEM updateMask = substituição INTEGRAL do documento (é o que
 * \`commitTournamentTx\` faz: transaction.set SEM merge). Os dois caminhos são medidos. */
async function patch(doc, uid, dados, mask) {
  let url = base + 'tournaments/' + doc;
  if (mask) url += '?' + mask.map(p => 'updateMask.fieldPaths=' + encodeURIComponent(p)).join('&');
  /* A criação legítima usa serverTimestamp. A regra que impede recriar torneio apagado
   * exige request.resource._nascidoEm == request.time; enviar uma string comum testaria
   * outra coisa. O REST representa serverTimestamp com updateTransforms. */
  const semCarimbo = Object.assign({}, dados);
  const transforms = [];
  if (semCarimbo._nascidoEm === SERVER_TIME) {
    delete semCarimbo._nascidoEm;
    transforms.push({ fieldPath: '_nascidoEm', setToServerValue: 'REQUEST_TIME' });
  }
  /* documents.patch não aceita transformações. A API Commit aceita e é a representação
   * REST exata de set(..., { merge:false }) com serverTimestamp. */
  if (transforms.length) {
    const r = await fetch(commitUrl, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok(uid), 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: [{
        update: { name: 'projects/' + P + '/databases/(default)/documents/tournaments/' + doc,
          fields: campos(semCarimbo) },
        updateTransforms: transforms
      }] })
    });
    return r.status;
  }
  const r = await fetch(url, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer ' + tok(uid), 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ fields: campos(semCarimbo) },
      transforms.length ? { updateTransforms: transforms } : {})),
  });
  return r.status;
}
async function apagar(doc, uid) {
  const r = await fetch(base + 'tournaments/' + doc, {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + tok(uid) } });
  return r.status;
}
async function patchSub(caminho, uid, dados) {
  const r = await fetch(base + caminho, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer ' + tok(uid), 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: campos(dados) }),
  });
  return r.status;
}

/* ── FIXTURES pelo Admin SDK: ignoram as regras de propósito. É a única forma de partir de
 * um torneio JÁ na fase 2 (que o cliente não pode mais fabricar) e medir o que ele tenta. */
const JOGO = { id: 'm1', p1: 'A', p2: 'B', status: 'pending' };
function baseNaoDividido(extra) {
  return Object.assign({
    name: 'Torneio de prova', creatorUid: ORG, adminUids: [ORG], isPublic: true,
    _nascidoEm: SERVER_TIME,
    status: 'active', format: 'Liga',
    memberUids: [ORG, JOG], participants: [{ uid: ORG }, { uid: JOG }],
    phases: [{ name: 'Fase 1', endDate: '2026-09-10' }, { name: 'Fase 2', endDate: '2026-09-20' }],
    currentPhaseIndex: 0, _phaseMaterialized: 0,
    matches: [], rounds: [], groups: [],
    checkedIn: {}, absent: {}, monarchWaitlist: {}, waitlist: [], standbyParticipants: [],
    _canonicalDraw: false,
  }, extra || {});
}
function baseDividido(extra) {
  return baseNaoDividido(Object.assign({
    _semPesados: ['matches'], _nJogos: 115, _nGrupos: 0, _nPartes: { matches: 115 },
    matches: [],                        // o jogo mora na subcoleção; no doc fica o array VAZIO
    currentPhaseIndex: 1, _phaseMaterialized: 1,
    phaseStartedAt: { '1': '2026-09-01T10:00:00.000Z' },
  }, extra || {}));
}
/* O DOCUMENTO DA FASE 2, com todo o rastro que o reset tem que limpar. */
function baseAvancado(extra) {
  return baseNaoDividido(Object.assign({
    currentPhaseIndex: 1, _phaseMaterialized: 1,
    phaseStartedAt: { '1': '2026-09-01T10:00:00.000Z' },
    phaseRounds: { '1': { rounds: [{ round: 1, matches: [] }] } },
    phaseLeagueState: { pool: ['A'] },
    currentStage: 'playoff', status: 'finished',
    matches: [JOGO], rounds: [{ round: 1, matches: [] }], groups: [{ nome: 'G1' }],
    standings: [{ nome: 'A', pts: 3 }], thirdPlaceMatch: { id: 'm3' }, rodadas: { '1': [] },
    sitOutHistory: { A: 1 }, ligaGhosts: { g1: true }, woHistory: { m1: 'A' },
    nextDrawAt: 1786000000000, lastAutoDrawAt: 1785000000000,
    tournamentStarted: '2026-09-01T09:00:00.000Z', finishedAt: '2026-09-02T09:00:00.000Z',
    finishNotifiedAt: '2026-09-02T09:05:00.000Z', durationMs: 86400000,
    lateIntegrated: { A: true }, _phaseResInfo: { via: 'swiss' }, _canonicalDraw: true,
    checkedIn: { [JOG]: true }, absent: { [ORG]: true }, monarchWaitlist: { G1: [JOG] },
    waitlist: [{ uid: FORA }], standbyParticipants: [{ uid: FORA }],
  }, extra || {}));
}
/* A FORMA FINAL do reset — exatamente o que \`_clearTournamentDraw\` deixa (incluindo o
 * \`phaseStartedAt\` que a leva de hoje passa a limpar) e nada além disso. */
function payloadReset(extra) {
  return Object.assign({
    name: 'Torneio de prova', creatorUid: ORG, adminUids: [ORG], isPublic: true,
    format: 'Liga', memberUids: [ORG, JOG],
    participants: [{ uid: ORG }, { uid: JOG }, { uid: FORA }],
    phases: [{ name: 'Fase 1', endDate: '2026-09-10' }, { name: 'Fase 2', endDate: '2026-09-20' }],
    status: 'closed',                       // 'finished' → 'closed'; os demais preservados
    currentPhaseIndex: 0, _phaseMaterialized: 0,
    currentStage: null, phaseRounds: null, phaseLeagueState: null, phaseStartedAt: null,
    standings: null, thirdPlaceMatch: null, rodadas: null, sitOutHistory: null,
    ligaGhosts: null, woHistory: null, nextDrawAt: null, lastAutoDrawAt: null,
    tournamentStarted: null, finishedAt: null, finishNotifiedAt: null, durationMs: null,
    lateIntegrated: null, _phaseResInfo: null,
    matches: [], rounds: [], groups: [], waitlist: [], standbyParticipants: [],
    checkedIn: {}, absent: {}, monarchWaitlist: {},
    _canonicalDraw: false,
  }, extra || {});
}

(async () => {
  const out = {};
  const fix = async (id, dados) => { await db.doc('tournaments/' + id).set(dados); return id; };

  // ══ POSITIVOS — o que a trava NÃO pode atrapalhar ═════════════════════════════
  await fix('p1', baseNaoDividido());
  out.P1_editar_phases = await patch('p1', ORG, {
    phases: [{ name: 'Grupos', endDate: '2026-09-12' }, { name: 'Fase 2', endDate: '2026-09-25' }],
  }, ['phases']);

  /* P2 mede o caso que quase virou regressão: o doc NUNCA teve \`currentPhaseIndex\` e a
   * aplicação de formato grava 0 (tournaments-draw.js:514, draw-decisions.js:231,
   * format2-ui.js:1186). Com \`null\` de default, "0 sobre ausente" seria MUDANÇA. */
  const semIndice = baseNaoDividido();
  delete semIndice.currentPhaseIndex; delete semIndice._phaseMaterialized;
  await fix('p2', semIndice);
  out.P2_aplicar_formato = await patch('p2', ORG, {
    phases: [{ name: 'Fase 1', format: 'Eliminatória Simples' }],
    currentPhaseIndex: 0, _phaseMaterialized: 0, matches: [],
  }, ['phases', 'currentPhaseIndex', '_phaseMaterialized', 'matches']);

  /* ⚠️ A FIXTURE NASCE COM O MESMO ELENCO QUE O RESET ENVIA (bloco 3, 23/set/2026). Antes ela vinha
   * sem FORA e o payload o injetava em participants: o "reset" MEXIA no elenco, e com a trava
   * nova isso é 403 — o positivo reprovaria por motivo certo, medindo a coisa errada. O reset que o
   * cliente pode fazer é o que NÃO toca elenco; o que toca é caso negativo (ELENCO_contorno_reset). */
  await fix('p3', baseAvancado({
    participants: [{ uid: ORG }, { uid: JOG }, { uid: FORA }],
    memberUids: [ORG, JOG],
    waitlist: [], standbyParticipants: [], monarchWaitlist: {},
  }));
  out.P3_reset_completo = await patch('p3', ORG, payloadReset(), null);
  await fix('quadra', baseAvancado({
    participants: [{ uid: ORG }, { uid: JOG }, { uid: FORA }],
    memberUids: [ORG, JOG],
    waitlist: [], standbyParticipants: [], monarchWaitlist: {},
  }));
  await db.doc('offlineTournamentLocks/quadra').set({ tournamentId: 'quadra', ownerUid: ORG, schema: 1 });
  await db.doc('offlineOrganizerLocks/' + ORG).set({ tournamentId: 'quadra', schema: 1 });
  out.quadraReset = await patch('quadra', ORG, payloadReset(), null);
  out.quadraDelete = await apagar('quadra', ORG);
  out.quadraDeleteLock = await fetch(base + 'offlineTournamentLocks/quadra', {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + tok(ORG) }
  }).then(r => r.status);
  out.quadraReadLock = await fetch(base + 'offlineOrganizerLocks/' + ORG, {
    headers: { Authorization: 'Bearer ' + tok(ORG) }
  }).then(r => r.status);
  out.quadraParticipant = await patch('quadra', JOG, { checkedIn: { [JOG]: true } }, ['checkedIn']);
  await fix('quadraOutro', baseNaoDividido({ status: 'closed' }));
  out.quadraOtherStart = await patch('quadraOutro', ORG, { status: 'in_progress' }, ['status']);
  await db.doc('offlineOrganizerLocks/' + ORG).delete();


  await fix('p4', baseNaoDividido({ matches: [JOGO] }));
  out.P4_placar_participante = await patch('p4', JOG, {
    matches: [Object.assign({}, JOGO, { status: 'completed', score: '6-4' })],
    updatedAt: '2026-09-02T12:00:00.000Z',
  }, ['matches', 'updatedAt']);

  await fix('p5', baseDividido());
  out.P5_presenca_em_dividido = await patch('p5', JOG, { checkedIn: { [JOG]: true } }, ['checkedIn']);

  await fix('p6', baseNaoDividido());
  out.P6_promote_lines = await patch('p6', ORG, {
    phases: [{ name: 'Fase 1', endDate: '2026-09-10', _promoteLines: 1 },
             { name: 'Fase 2', endDate: '2026-09-20' }],
  }, ['phases']);

  await fix('p7', baseNaoDividido());
  out.P7_delete_nao_dividido = await apagar('p7', ORG);

  /* P8 não estava no roteiro e entrou porque é o modo de falhar que a trava PODIA causar:
   * torneio dividido cujo documento NÃO TEM o campo \`matches\` (o writer só zera o array
   * quando ele já existe — tournament-split-core.js:355). Exigir presença travaria TODA
   * escrita nesse torneio. Com \`[]\` de default, ausente conta como vazio. */
  const divSemMatches = baseDividido();
  delete divSemMatches.matches;
  await fix('p8', divSemMatches);
  out.P8_dividido_sem_campo_matches = await patch('p8', JOG, { checkedIn: { [JOG]: true } }, ['checkedIn']);

  /* C1 INVERTIDO em 23/set/2026: a rota direta de create FECHOU (allow create: if false).
   * Torneio nasce pela Function. O caso continua aqui porque virou a prova do fechamento. */
  out.C1_create_normal = await patch('c1', ORG, baseNaoDividido(), null);

  /* ══ NASCIMENTO COM ELENCO FORJADO ════════════════════════════════════════════
   * Os tres satisfazem por INTEIRO as condicoes ANTIGAS do create (uid proprio, carimbo
   * com transform REQUEST_TIME, fase 0, sem marcador de divisao) — senao o 403 viria da
   * barreira velha e a prova seria outra. O que eles tinham de arbitrario era o ELENCO:
   * nascer com o uid de terceiro dentro, e a contencao do update congelar a mentira. */
  out.C2_create_memberUids_de_terceiro = await patch('c2', ORG,
    baseNaoDividido({ memberUids: [ORG, JOG, FORA] }), null);
  out.C3_create_participants_povoado = await patch('c3', ORG,
    baseNaoDividido({ participants: [{ uid: ORG }, { uid: FORA }] }), null);
  out.C4_create_waitlist_povoada = await patch('c4', ORG,
    baseNaoDividido({ waitlist: [{ uid: FORA }] }), null);

  // ══ NEGATIVOS — cada um fecha UM bypass ═══════════════════════════════════════
  // N1: o avanço de fase escrito à mão pelo cliente antigo. É O BUG.
  await fix('n1', baseNaoDividido());
  out.N1_currentPhaseIndex = await patch('n1', ORG, { currentPhaseIndex: 1 }, ['currentPhaseIndex']);

  // N2: materializar a fase seguinte sem passar pela CF.
  await fix('n2', baseNaoDividido());
  out.N2_phaseMaterialized = await patch('n2', ORG, { _phaseMaterialized: 1 }, ['_phaseMaterialized']);

  // N3: os dois juntos — o avanço COMPLETO como o cliente o escrevia.
  await fix('n3', baseNaoDividido());
  out.N3_os_dois = await patch('n3', ORG, { currentPhaseIndex: 1, _phaseMaterialized: 1 },
    ['currentPhaseIndex', '_phaseMaterialized']);

  // N4: só o CARIMBO (phases-engine.js:2208). Sem ele na trava, o cliente marcaria a fase
  // como iniciada e a regressiva/prazo passariam a contar de uma data que ele escolheu.
  await fix('n4', baseNaoDividido());
  out.N4_phaseStartedAt = await patch('n4', ORG,
    { phaseStartedAt: { '1': '2026-09-02T10:00:00.000Z' } }, ['phaseStartedAt']);

  // N5: as rodadas namespaced por fase (phases-engine.js:2226) — materialização por outro nome.
  await fix('n5', baseNaoDividido());
  out.N5_phaseRounds = await patch('n5', ORG,
    { phaseRounds: { '1': { rounds: [{ round: 1, matches: [] }] } } }, ['phaseRounds']);

  // N6: APAGAR o marcador. Sem ele, o app volta a acreditar que o documento tem tudo —
  // e o torneio abre sem os 115 jogos que continuam na subcoleção.
  await fix('n6', baseDividido());
  out.N6_remover_semPesados = await patch('n6', ORG, {}, ['_semPesados']);

  // N7: mesma fuga com lista vazia (que é como \`dividido()\` lê "não dividido").
  await fix('n7', baseDividido());
  out.N7_semPesados_vazio = await patch('n7', ORG, { _semPesados: [] }, ['_semPesados']);

  // N8: e com o TIPO trocado — \`{}\` não é lista, e um \`dividido()\` escrito por presença
  // (em vez de \`is list && size()>0\`) responderia "não dividido" aqui.
  await fix('n8', baseDividido());
  out.N8_semPesados_mapa = await patch('n8', ORG, { _semPesados: {} }, ['_semPesados']);

  // N9: devolver os jogos PRO DOCUMENTO num torneio dividido — duas cópias divergindo e o
  // teto de 1 MB de volta.
  await fix('n9', baseDividido());
  out.N9_matches_cheio_em_dividido = await patch('n9', ORG, { matches: [JOGO] }, ['matches']);

  // N10: \`matches\` com o TIPO trocado. \`size()==0\` sozinho não vê a diferença.
  await fix('n10', baseDividido());
  out.N10_matches_mapa = await patch('n10', ORG, { matches: {} }, ['matches']);

  // N11: \`matches: null\` — "não sei" gravado por cima de "não tem". É a classe do bug que
  // apagava resultado confirmado, e é por isso que ausente≠nulo aqui.
  await fix('n11', baseDividido());
  out.N11_matches_nulo = await patch('n11', ORG, { matches: null }, ['matches']);

  // N12: baixar o CONTADOR. Um cliente com cache frio prometeria menos do que existe e a
  // tela nunca mais buscaria o resto — o "0 INSCRITOS" do PWA por outro caminho.
  await fix('n12', baseDividido());
  out.N12_nJogos_alterado = await patch('n12', ORG, { _nJogos: 3 }, ['_nJogos']);

  // N13: o avanço ESCONDIDO num save comum (merge com outros campos legítimos).
  await fix('n13', baseNaoDividido());
  out.N13_merge_com_avanco = await patch('n13', ORG,
    { name: 'Nome novo', currentPhaseIndex: 1 }, ['name', 'currentPhaseIndex']);

  // N14: substituição INTEGRAL do documento (transaction.set sem merge) carregando o avanço.
  await fix('n14', baseNaoDividido());
  out.N14_substituicao_integral = await patch('n14', ORG,
    baseNaoDividido({ currentPhaseIndex: 1, _phaseMaterialized: 1 }), null);

  // N15: em DUAS ETAPAS — \`currentStage\` é livre de propósito (passa), e é justamente por
  // isso que a segunda etapa tem que cair. Livre um, travado o outro.
  await fix('n15', baseNaoDividido());
  out.N15a_currentStage_livre = await patch('n15', ORG, { currentStage: 'playoff' }, ['currentStage']);
  out.N15b_depois_o_indice = await patch('n15', ORG, { currentPhaseIndex: 1 }, ['currentPhaseIndex']);

  // N16: NASCER na fase 3. Trava de mudança sem trava de valor inicial não trava nada:
  // o estado fabricado no create ficaria congelado e legítimo pra sempre.
  out.N16_create_com_indice = await patch('n16', ORG,
    baseNaoDividido({ currentPhaseIndex: 2, _phaseMaterialized: 2 }), null);

  // N17: nascer DECLARANDO-SE dividido, sem nada morar fora — o app abriria buscando
  // subcoleção vazia e pintaria "0 inscritos" pra sempre.
  out.N17_create_com_semPesados = await patch('n17', ORG,
    baseNaoDividido({ _semPesados: ['matches'] }), null);

  // N18: apagar torneio DIVIDIDO deixaria as subcoleções órfãs (apagar doc não apaga o que
  // está abaixo). É a origem dos 151 \`results\` órfãos, agora em escala de torneio inteiro.
  await fix('n18', baseDividido());
  out.N18_delete_dividido = await apagar('n18', ORG);

  // N19: o reset COMPLETO num torneio dividido — o documento diria "fase 0, zero jogo" com
  // 115 jogos vivos na subcoleção, que o cliente não pode apagar.
  await fix('n19', baseDividido({ _canonicalDraw: true }));
  out.N19_reset_em_dividido = await patch('n19', ORG,
    payloadReset({ _semPesados: ['matches'], _nJogos: 115, _nPartes: { matches: 115 }, _nGrupos: 0 }), null);

  // N20: reset PARCIAL — tudo limpo MENOS o carimbo. É o reset de hoje, e é o que fazia a
  // fase "voltar" sozinha. Faltou um campo ⇒ não é reset ⇒ permission-denied.
  await fix('n20', baseAvancado());
  out.N20_reset_parcial = await patch('n20', ORG,
    payloadReset({ phaseStartedAt: { '1': '2026-09-01T10:00:00.000Z' } }), null);

  // N21: a subcoleção dos jogos continua fechada ao cliente (regressão da porta única de CF).
  await db.doc('tournaments/n21').set(baseDividido());
  await db.doc('tournaments/n21/matches/m1').set({ jogo: JOGO, playerUids: [JOG] });
  out.N21_escrita_em_matches = await patchSub('tournaments/n21/matches/m1', JOG, { placar: '6-4' });

  /* ══ BLOCO 3 DA REFORMA: O ELENCO NÃO SE ALTERA PELO NAVEGADOR ═══════════════════════
   * A inscrição migrou para o servidor (53 portas onCall escrevem elenco nos dois codebases);
   * a rota CRUA continuava aberta. Estes casos medem elencoIntacto().
   * ⛔ SEED ÚNICO com os SETE campos POVOADOS, e cada caso altera EXCLUSIVAMENTE o seu: com campo
   * ausente, a comparação mediria "apareceu" em vez de "mudou", e ausência/tipo contaminaria. */
  const SEED_ELENCO = {
    name: 'Elenco', creatorUid: ORG, isPublic: true, status: 'active', format: 'Liga',
    participants: [{ uid: ORG }, { uid: JOG }],
    standbyParticipants: [{ uid: FORA }],
    waitlist: [{ uid: FORA }],
    monarchWaitlist: { A: [{ uid: FORA }] },
    memberUids: [ORG, JOG],
    playerUids: [ORG, JOG],
    teamOrigins: { t1: 'sorteio' },
    currentPhaseIndex: 0,
  };
  const CAMPOS_ELENCO = {
    participants: [{ uid: ORG }],
    standbyParticipants: [],
    waitlist: [],
    monarchWaitlist: {},
    memberUids: [ORG],
    playerUids: [ORG],
    teamOrigins: { t1: 'manual' },
  };
  /* ⛔ ATOR = ORGANIZADOR NOS SETE. Trocar de ator troca o RAMO de autorização (admin × diff de
   * participante) e um 403 deixaria de provar que quem barrou foi a trava do elenco. */
  let _i = 0;
  for (const campo of Object.keys(CAMPOS_ELENCO)) {
    _i++;
    const doc = 'el' + _i;
    await fix(doc, SEED_ELENCO);
    out['ELENCO_' + campo] = await patch(doc, ORG, { [campo]: CAMPOS_ELENCO[campo] }, [campo]);
  }
  /* ⛔ E DOIS COMO PARTICIPANTE: sete negativos só como organizador não pegariam a trava posta
   * apenas no ramo administrativo — e o participante altera estes dois HOJE. */
  await fix('elp1', SEED_ELENCO);
  out.ELENCO_participante_standby = await patch('elp1', JOG, { standbyParticipants: [] }, ['standbyParticipants']);
  await fix('elp2', SEED_ELENCO);
  out.ELENCO_participante_waitlist = await patch('elp2', JOG, { waitlist: [] }, ['waitlist']);

  /* Contorno clássico: elenco junto de um campo permitido, na mesma escrita. */
  await fix('elc', SEED_ELENCO);
  out.ELENCO_contorno_com_campo_ok = await patch('elc', ORG,
    { name: 'Outro nome', memberUids: [ORG] }, ['name', 'memberUids']);

  /* Contorno pelo RESET: ehResetOk() não compara elenco — se a trava fosse escape dele, bastava
   * mandar o elenco alterado numa forma válida de reset. */
  await fix('elr', SEED_ELENCO);
  out.ELENCO_contorno_reset = await patch('elr', ORG,
    Object.assign(payloadReset({}), { participants: [{ uid: ORG }] }), null);

  /* CONTROLE POSITIVO: update que NÃO toca elenco continua passando — senão a regra poderia ter
   * fechado o documento inteiro e o teste não veria. */
  await fix('elok', SEED_ELENCO);
  out.ELENCO_sem_tocar_elenco = await patch('elok', ORG, { name: 'Nome novo' }, ['name']);

  console.log('__JSON__' + JSON.stringify(out));
  process.exit(0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
`;
}

function rodar(rulesFile, port, rotulo) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-fase-'));
  const cfg = path.join(tmp, 'firebase.json');
  const drv = path.join(tmp, 'driver.js');
  fs.writeFileSync(cfg, JSON.stringify({
    firestore: { rules: rulesFile },
    emulators: { firestore: { port }, ui: { enabled: false }, singleProjectMode: true },
  }));
  fs.writeFileSync(drv, driver(port));
  let out;
  try {
    out = rodarNoEmulador([
      'emulators:exec', '--only', 'firestore', '--config', cfg, '--project', PROJECT,
      'node ' + JSON.stringify(drv),
    ], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024,
      // Um emulador que não conseguiu iniciar antes ficava aguardado indefinidamente pelo
      // execFileSync e congelava a suíte inteira de publicação. Falhar com o diagnóstico
      // do Firebase é verificável; esperar sem limite não é.
      timeout: 180000,
      env: Object.assign({}, process.env, {
        SP_ADMIN: path.join(ROOT, 'functions', 'node_modules', 'firebase-admin'),
        NO_UPDATE_NOTIFIER: '1',
        PATH: '/opt/homebrew/opt/openjdk@21/bin:/opt/homebrew/opt/openjdk/bin:' + process.env.PATH,
      }),
    });
  } catch (e) {
    /* firebase-tools às vezes sai 2 depois de desligar o emulador, mesmo com o driver em 0.
     * O protocolo é o marcador JSON: sem ele a exceção continua fatal. */
    out = String(e.stdout || '') + String(e.stderr || '');
  }
  const m = /__JSON__(\{.*\})/.exec(out);
  if (!m) throw new Error(rotulo + ' não devolveu resultado:\n' + out.slice(-3000));
  return JSON.parse(m[1]);
}

/* CONTROLE: as MESMAS rules sem a trava. Sem o "passava antes", um 403 não prova que a
 * regra nova recusou — prova só que ALGUMA regra recusou.
 * ⚠️ A trava sai por `|| true`, não por remoção: apagar as chamadas deixaria
 * `faseIntacta`/`ehResetOk`/`dividido` sem chamador e o compilador acusaria "Unused
 * function" — ruído que não é o que se está medindo. */
function regrasSemTrava() {
  const atual = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  let old = atual;
  const troca = (de, para, nome) => {
    const antes = old;
    old = old.replace(de, para);
    if (old === antes) throw new Error('controle: não achei ' + nome + ' em firestore.rules');
  };
  troca(`&& ((resetDeFaseCandidato() && ehResetOk())
          || (faseIntacta() && planoIntercaladoIntacto() && categoryAlternationIntact()))`,
    `&& ((resetDeFaseCandidato() && ehResetOk())
          || (faseIntacta() && planoIntercaladoIntacto() && categoryAlternationIntact()) || true)`, 'a trava do update');
  /* ⛔ A trava do ELENCO sai por `|| true` também — apagar a chamada deixaria `elencoIntacto()`
   * órfã e as Rules NÃO COMPILARIAM: o controle morreria por compilação e mediria nada. */
  troca('&& elencoIntacto()', '&& (elencoIntacto() || true)', 'a trava do elenco');
  troca('&& !dividido();', '&& (!dividido() || true);', 'a trava do delete');
  /* ⛔ O CREATE VOLTA A EXISTIR — E SÓ DENTRO DE `tournaments`.
   * Aqui `|| true` não serve: com `allow create: if false` o controle recusaria igual e os
   * 403 do lado A não provariam nada. Então o controle RESTAURA o predicado antigo — porém
   * SEM as cláusulas de fase/divisão, senão N16/N17 (que exigem 200 aqui) morreriam.
   * ⚠️ E a troca é RECORTADA: depois desta leva existem TRÊS `allow create: if false;` nas
   * rules; um replace global abriria a porta errada e deixaria `tournaments` fechado. */
  {
    const ini = old.indexOf('match /tournaments/{tournamentId}');
    if (ini < 0) throw new Error('controle: não achei o bloco de tournaments');
    const fim = old.indexOf('allow update:', ini);
    if (fim < 0) throw new Error('controle: não achei o allow update de tournaments');
    const bloco = old.slice(ini, fim);
    const alvo = 'allow create: if false;';
    const n = bloco.split(alvo).length - 1;
    if (n !== 1) throw new Error('controle: esperava 1 `' + alvo + '` no bloco de tournaments, achei ' + n);
    const antigo = [
      'allow create: if request.auth != null',
      '        && request.resource.data.creatorUid is string',
      '        && request.resource.data.creatorUid == request.auth.uid',
      '        && request.resource.data._nascidoEm == request.time;',
    ].join('\n');
    old = old.slice(0, ini) + bloco.replace(alvo, antigo) + old.slice(fim);
  }
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sp-fase-old-')), 'sem-trava.rules');
  fs.writeFileSync(file, old);
  return file;
}

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.error('  ✗ ' + msg); } }

console.log('──── rules-contencao-avanco-de-fase ────');
const A = rodar(path.join(ROOT, 'firestore.rules'), PORT_ATUAL, 'regras atuais');
console.log('  medido: ' + JSON.stringify(A));

// ── POSITIVOS ────────────────────────────────────────────────────────────────
ok(A.P1_editar_phases === 200, 'P1 organizador edita phases[].name/endDate — veio ' + A.P1_editar_phases);
ok(A.P2_aplicar_formato === 200, 'P2 aplicar formato grava índice 0 sobre doc SEM o campo — veio ' + A.P2_aplicar_formato);
ok(A.P3_reset_completo === 200, 'P3 reset COMPLETO em torneio não dividido — veio ' + A.P3_reset_completo);
ok(A.quadraReset === 403, 'Quadra: reset de chave protegida recusado — ' + A.quadraReset);
ok(A.quadraDelete === 403, 'Quadra: delete direto de torneio protegido recusado — ' + A.quadraDelete);
ok(A.quadraDeleteLock === 403 && A.quadraReadLock === 403, 'Quadra: travas exclusivas do servidor');
ok(A.quadraParticipant === 200, 'Quadra: presença do participante preservada — ' + A.quadraParticipant);
ok(A.quadraOtherStart === 403, 'Quadra: início direto de outro torneio recusado — ' + A.quadraOtherStart);

ok(A.P4_placar_participante === 200, 'P4 participante lança placar em não dividido — veio ' + A.P4_placar_participante);
ok(A.P5_presenca_em_dividido === 200, 'P5 presença em torneio DIVIDIDO — veio ' + A.P5_presenca_em_dividido);
ok(A.P6_promote_lines === 200, 'P6 phases[0]._promoteLines = 1 — veio ' + A.P6_promote_lines);
ok(A.P7_delete_nao_dividido === 200, 'P7 apagar torneio NÃO dividido — veio ' + A.P7_delete_nao_dividido);
ok(A.P8_dividido_sem_campo_matches === 200,
   'P8 torneio dividido SEM o campo `matches` no doc segue escrevível — veio ' + A.P8_dividido_sem_campo_matches);
ok(A.C1_create_normal === 403,
   '🔒 C1 criar torneio pela rota DIRETA é negado — quem cria é a Function — veio ' + A.C1_create_normal);
ok(A.C2_create_memberUids_de_terceiro === 403,
   '🔒 C2 nascer com `memberUids` de terceiro — veio ' + A.C2_create_memberUids_de_terceiro);
ok(A.C3_create_participants_povoado === 403,
   '🔒 C3 nascer com `participants` povoado — veio ' + A.C3_create_participants_povoado);
ok(A.C4_create_waitlist_povoada === 403,
   '🔒 C4 nascer com `waitlist` povoada por FORA — veio ' + A.C4_create_waitlist_povoada);

// ── NEGATIVOS ────────────────────────────────────────────────────────────────
const neg = [
  ['N1_currentPhaseIndex', 'N1 🔒 cliente NÃO avança a fase (currentPhaseIndex)'],
  ['N2_phaseMaterialized', 'N2 🔒 cliente NÃO materializa fase (_phaseMaterialized)'],
  ['N3_os_dois', 'N3 🔒 o avanço COMPLETO (índice + materialização)'],
  ['N4_phaseStartedAt', 'N4 🔒 cliente NÃO carimba o início da fase (phaseStartedAt)'],
  ['N5_phaseRounds', 'N5 🔒 cliente NÃO cria as rodadas da fase (phaseRounds)'],
  ['N6_remover_semPesados', 'N6 🔒 cliente NÃO apaga o marcador _semPesados'],
  ['N7_semPesados_vazio', 'N7 🔒 nem o esvazia ([])'],
  ['N8_semPesados_mapa', 'N8 🔒 nem troca o TIPO dele ({})'],
  ['N9_matches_cheio_em_dividido', 'N9 🔒 jogos NÃO voltam pro documento dividido'],
  ['N10_matches_mapa', 'N10 🔒 matches:{} (tipo trocado) em dividido'],
  ['N11_matches_nulo', 'N11 🔒 matches:null ("não sei" por cima de "não tem")'],
  ['N12_nJogos_alterado', 'N12 🔒 contador _nJogos não se mexe em dividido'],
  ['N13_merge_com_avanco', 'N13 🔒 avanço escondido num save comum (merge)'],
  ['N14_substituicao_integral', 'N14 🔒 avanço por substituição INTEGRAL do doc'],
  ['N15b_depois_o_indice', 'N15 🔒 duas etapas: currentStage passa, o índice cai'],
  ['N16_create_com_indice', 'N16 🔒 torneio NÃO nasce na fase 3'],
  ['N17_create_com_semPesados', 'N17 🔒 torneio NÃO nasce declarando-se dividido'],
  ['N18_delete_dividido', 'N18 🔒 torneio DIVIDIDO não se apaga pelo cliente'],
  ['N19_reset_em_dividido', 'N19 🔒 reset completo em DIVIDIDO é negado'],
  ['N20_reset_parcial', 'N20 🔒 reset PARCIAL (sem limpar phaseStartedAt) é negado'],
  ['N21_escrita_em_matches', 'N21 🔒 subcoleção matches segue fechada ao cliente'],
];
neg.forEach(([k, texto]) => ok(A[k] === 403, texto + ' — veio ' + A[k]));
ok(A.N15a_currentStage_livre === 200, 'N15a controle: currentStage é LIVRE — veio ' + A.N15a_currentStage_livre);

/* ── BLOCO 3: o elenco não se altera pelo navegador ───────────────────────────── */
const CAMPOS_EL = ['participants', 'standbyParticipants', 'waitlist', 'monarchWaitlist',
  'memberUids', 'playerUids', 'teamOrigins'];
CAMPOS_EL.forEach((c) => ok(A['ELENCO_' + c] === 403,
  '🔒 organizador NÃO altera `' + c + '` pelo navegador — veio ' + A['ELENCO_' + c]));
ok(A.ELENCO_participante_standby === 403,
  '🔒 e a trava está ACIMA do ramo: participante não altera `standbyParticipants` — veio ' + A.ELENCO_participante_standby);
ok(A.ELENCO_participante_waitlist === 403,
  '🔒 idem `waitlist` — veio ' + A.ELENCO_participante_waitlist);
ok(A.ELENCO_contorno_com_campo_ok === 403,
  '🔒 contorno: elenco junto de um campo permitido — veio ' + A.ELENCO_contorno_com_campo_ok);
ok(A.ELENCO_contorno_reset === 403,
  '🔒 contorno pelo RESET (ehResetOk não olha elenco) — veio ' + A.ELENCO_contorno_reset);
ok(A.ELENCO_sem_tocar_elenco === 200,
  'controle: update que NÃO toca elenco continua passando — veio ' + A.ELENCO_sem_tocar_elenco);

// ── CONTROLE: sem a trava, os bypasses passavam ──────────────────────────────
console.log('  ── controle (mesmas rules SEM a trava) ──');
const B = rodar(regrasSemTrava(), PORT_CONTROLE, 'controle');
console.log('  medido: ' + JSON.stringify(B));
[
  ['N1_currentPhaseIndex', 'o avanço de fase passava'],
  ['N4_phaseStartedAt', 'o carimbo passava'],
  ['N6_remover_semPesados', 'apagar o marcador passava'],
  ['N9_matches_cheio_em_dividido', 'devolver jogos pro doc passava'],
  ['N16_create_com_indice', 'nascer na fase 3 passava'],
  ['N17_create_com_semPesados', 'nascer "dividido" passava'],
  ['C1_create_normal', 'criar torneio DIRETO passava'],
  ['C2_create_memberUids_de_terceiro', 'nascer com memberUids de terceiro passava'],
  ['C3_create_participants_povoado', 'nascer com participants povoado passava'],
  ['C4_create_waitlist_povoada', 'nascer com waitlist povoada passava'],
  ['N18_delete_dividido', 'apagar torneio dividido passava'],
].forEach(([k, texto]) => ok(B[k] === 200, 'controle: ' + texto + ' — veio ' + B[k]));
/* ⛔ O A/B DO ELENCO: sem a trava, CADA um dos sete passava. Sem esta metade, um 403 acima
 * provaria só que ALGUMA regra recusou — e a suíte de inscrição já recusa por outros motivos. */
CAMPOS_EL.forEach((c) => ok(B['ELENCO_' + c] === 200,
  'controle: alterar `' + c + '` passava antes desta leva — veio ' + B['ELENCO_' + c]));
ok(B.ELENCO_participante_standby === 200,
  'controle: participante alterava `standbyParticipants` — veio ' + B.ELENCO_participante_standby);
ok(B.ELENCO_participante_waitlist === 200,
  'controle: participante alterava `waitlist` — veio ' + B.ELENCO_participante_waitlist);
// N21 é regra antiga (`allow write: if false`): tem que continuar 403 nos DOIS lados.
ok(B.N21_escrita_em_matches === 403, 'controle: matches já era fechada antes desta leva — veio ' + B.N21_escrita_em_matches);

console.log(fail === 0
  ? '✅ rules-contencao-avanco-de-fase: ' + pass + ' asserções'
  : '❌ ' + fail + ' falha(s) / ' + pass + ' ok');
process.exit(fail === 0 ? 0 : 1);
