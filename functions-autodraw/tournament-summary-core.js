/* RESUMO DO TORNEIO — o documento leve que a TELA INICIAL passa a ler.
 *
 * POR QUE EXISTE (25/ago/2026, decisão do dono):
 *   _"na dashboard precisamos da versão reduzida sempre e clicando no torneio traz
 *   os detalhes. esse sempre foi o desenho."_
 * E a implementação tinha derivado disso: hoje a tela inicial baixa o documento
 * INTEIRO de cada torneio — chave, inscritos, placares, histórico — só pra desenhar
 * um cartão com nome, data e local. MEDIDO na base real:
 *     documento médio 12 KB · maior 174 KB (o Confra)
 *     pesos internos: rounds 72KB · participants 61KB · history 36KB
 *                     logoData 35KB · matches 27KB · standings 13KB
 *     ~30 torneios ⇒ ~360 KB baixados E re-analisados a cada abertura e a cada
 *     eco do servidor.
 * E o cartão ainda RECALCULA por torneio (`_computeStandings` roda dentro dele):
 * medido, 1,5ms por torneio — ~210ms no celular com 28 torneios, a cada desenho.
 *
 * O RESUMO CARREGA O QUE O CARTÃO CONSOME, JÁ CALCULADO. É por isso que ele tem
 * contagens e progresso em vez de `participants`/`rounds`/`matches`: o servidor
 * calcula UMA vez por mudança, em vez de cada aparelho recalcular a cada desenho.
 *
 * ⛔ NUNCA carregar base64 aqui (`logoData`, `coverPhotoData`): são 35 KB e mais
 *    por documento e matariam o propósito. Só URL. Há teste travando isso.
 * ⛔ O resumo é DERIVADO — nunca fonte da verdade. Quem manda é `tournaments/{id}`;
 *    se divergir, o resumo se corrige na próxima escrita (é regenerado inteiro).
 *
 * Este arquivo é PURO (sem firebase-admin) pra poder ser testado no `npm test`.
 */

// ── busca: nome normalizado + palavras ────────────────────────────────────────
// Firestore não tem busca textual. Com `nameLower` dá pra fazer prefixo
// (`>= termo` / `<= termo + ''`) e com `tokens` dá pra casar palavra solta
// via `array-contains`. Serve à escala de hoje e pode ser trocado por um serviço
// de busca sem mudar o formato do resumo.
function _semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}
function _tokens(partes) {
  var texto = _semAcento(partes.filter(Boolean).join(' ')).toLowerCase();
  var brutos = texto.split(/[^a-z0-9]+/);
  var vistos = Object.create(null);
  var out = [];
  for (var i = 0; i < brutos.length; i++) {
    var p = brutos[i];
    if (p.length < 2) continue;          // "de", "e", "a" não ajudam a achar nada
    if (vistos[p]) continue;
    vistos[p] = 1;
    out.push(p);
    if (out.length >= 40) break;         // teto: token demais engorda o resumo
  }
  return out;
}

function _arr(x) { return Array.isArray(x) ? x : []; }

function _dateCardColors(t) {
  try {
    return require('./date-card-colors-core').validate(t && t.dateCardColors);
  } catch (_) {
    return null;
  }
}

// O torneio canônico não guarda o elenco completo em `participants`: as
// inscrições e as duplas vivem em `registrations`. Contar a fotografia dividida
// devolvia 96/48 mesmo com 128 inscrições e 64 duplas confirmadas no servidor.
function canonicalCounts(registrations, expectedCount) {
  if (!Array.isArray(registrations) || registrations.length !== expectedCount) {
    throw new Error('contagem de inscrições canônicas divergente');
  }
  var active = registrations.filter(function (r) { return r && r.status !== 'withdrawn'; });
  var pairs = Object.create(null);
  active.forEach(function (r) {
    if (!r.registrationId || !r.participantKey) throw new Error('inscrição canônica sem identidade');
    if (r.fixedPairId) {
      var pairId = String(r.fixedPairId);
      var pair = pairs[pairId] || (pairs[pairId] = { count: 0, status: r.status });
      if (pair.status !== r.status) throw new Error('status divergente na dupla canônica: ' + pairId);
      pair.count++;
    }
  });
  Object.keys(pairs).forEach(function (id) {
    if (pairs[id].count !== 2) throw new Error('dupla canônica incompleta: ' + id);
  });
  return { people: active.length, teams: Object.keys(pairs).length };
}

/** Garante que qualquer gravação pública use todos os cálculos oficiais do app. */
function validarHelpers(H) {
  if (!H || typeof H.progress !== 'function' || typeof H.competitors !== 'function' ||
      typeof H.waitlistPeople !== 'function') {
    throw new Error('helpers oficiais do resumo indisponíveis');
  }
  return H;
}

/** Aplica a fotografia canônica de inscrições, quando o torneio nasceu nativo. */
function helpersComInscricoes(torneio, helpers, registrations) {
  var H = Object.assign({}, validarHelpers(helpers));
  var migracao = torneio && torneio.canonicalRegistrationMigration;
  if (migracao && migracao.fingerprint) {
    var expected = Number(migracao.registrationCount);
    if (!Number.isInteger(expected) || expected < 0) throw new Error('recibo canônico inválido');
    var canonical = canonicalCounts(registrations || [], expected);
    H.activeRegistrationsCount = canonical.people;
  }
  return H;
}


// ⛔ AQUI NÃO SE REIMPLEMENTA REGRA. Os derivados (progresso, competidores, espera)
// vêm das MESMAS funções que a tela usa, injetadas em `H`. MEDIDO em 25/ago/2026:
// a primeira versão deste arquivo calculava por conta própria e DIVERGIA do app em
// 10 dos 28 torneios da base real — Confra 143 competidores contra 146, "Misto
// FUTVOLEI" com progresso 0/7 contra 12/19. Número errado no cartão é pior que
// cartão lento, e é exatamente a armadilha da "segunda versão da regra" que este
// projeto já pagou caro. Sem `H`, os campos derivados saem NULL — nunca chutados.
/**
 * Constrói o resumo de um torneio. PURO: mesma entrada, mesma saída.
 * @param {object} t documento completo de `tournaments/{id}`
 * @param {string} id id do documento
 * @returns {object|null}
 */
function buildSummary(t, id, H, competitorProjection) {
  if (!t || typeof t !== 'object') return null;
  H = H || {};
  var fingerprinted = !!(t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint);
  var projectionAvailable = !fingerprinted || !!(competitorProjection && typeof competitorProjection === 'object');
  var competitorSource = fingerprinted ? competitorProjection : t;
  var prog = (typeof H.progress === 'function') ? (H.progress(t) || null) : null;
  var comp = projectionAvailable && typeof H.competitors === 'function'
    ? (H.competitors(competitorSource) || null) : null;
  var espera = projectionAvailable && typeof H.waitlistPeople === 'function'
    ? H.waitlistPeople(competitorSource) : null;
  var nome = String(t.name || '').trim();
  var local = String(t.venueName || t.venue || '').trim();
  var esporte = String(t.sport || '').trim();
  var participantes = _arr(t.participants);
  var index = summaryIndexFields(t, id);
  var categorySource = _arr(t.categoryDefinitions).length
    ? _arr(t.categoryDefinitions).filter(function (c) { return c && c.enabled !== false; })
    : _arr(t.categories);
  var categoryNames = categorySource.map(function (c) {
    return String((c && (c.name || c.label || c)) || '').trim();
  }).filter(Boolean);
  var categoryCount = categoryNames.length;
  var summaryV2Valid = projectionAvailable && typeof H.competitors === 'function' &&
    typeof H.waitlistPeople === 'function' && comp && typeof comp.people === 'number' && Number.isFinite(comp.people) &&
    typeof comp.teams === 'number' && Number.isFinite(comp.teams) &&
    typeof espera === 'number' && Number.isFinite(espera);

  return {
    id: index.id,

    // ── ⭐ O QUE O CARTÃO AINDA PEDIA DO DOCUMENTO INTEIRO (2.0.90) ──────────
    // MEDIDO: dos 33 campos que `renderTournamentCard` lê, 20 já estavam aqui.
    // Estes fecham a conta e são o que permite a LISTA parar de baixar o torneio
    // completo — 236 KB do Confra pra desenhar duas linhas.
    // ⛔ `_resumo` é a MARCA: quem precisa do torneio de verdade (a tela de
    // detalhe) reconhece por ela e vai buscar o documento completo.
    _resumo: true,
    categories: _arr(t.categories).map(function (c) { return String(c || ''); }),
    venuePhotoUrl: String(t.venuePhotoUrl || ''),
    finishNotifiedAt: t.finishNotifiedAt || null,
    // co-organizadores ATIVOS, com o mesmo formato que o cartão espera
    coHosts: _arr(t.coHosts).filter(function (c) { return c && c.status === 'active'; })
      .map(function (c) { return { uid: String(c.uid || ''), status: 'active' }; }),
    // "estou inscrito?" / "estou na espera?" — o cartão decide o botão com isso.
    // ⛔ uids, nunca nomes: identidade é uid neste app.
    participantUids: _arr(t.participants).map(function (p) {
      return String((p && (p.uid || p.p1Uid)) || '');
    }).filter(Boolean),
    standbyUids: _arr(t.standbyParticipants).concat(_arr(t.waitlist)).map(function (p) {
      return String((p && (p.uid || p.p1Uid)) || '');
    }).filter(Boolean),
    /* ⛔⛔ ESTE DOCUMENTO É LIDO SEM AUTENTICAÇÃO — e o Firestore entrega o documento
     * INTEIRO ou nada. Não existe "esconder um campo" por regra: quem não pode ser
     * público não mora aqui. (24/set/2026)
     *
     * Saiu `organizerEmail`, que ninguém lia daqui — varri o cliente e as três codebases.
     * Era carga numa superfície anônima.
     *
     * E saiu o mapa de VOTOS das enquetes, que era o vazamento maior: voto legado é
     * chaveado por E-MAIL, então as CHAVES deste mapa eram e-mails de participantes.
     * MEDIDO em `js/views/dashboard.js`, que consulta `votes[email]`.
     *
     * ⛔ A PROJEÇÃO É POR SUBTRAÇÃO, NUNCA POR LISTA DE CAMPOS. Tentei listar o que o
     * cartão usa e esqueci `opt.key`, que o leitor chama `.replace()` — a lista quebraria
     * a tela de quem está com o app ABERTO. Então a enquete é copiada inteira e só o mapa
     * de votos é trocado.
     * ⛔ `votes` fica como objeto VAZIO, não ausente: a aba já aberta tem o JS velho e vai
     * ler este resumo assim que ele for regravado. Sem o campo, ela quebra em
     * `votes[email]` e em `Object.keys(votes)`. A forma continua; sai o conteúdo.
     * ⚠️ Preço: a aba velha mostra "0 votos" até recarregar. Contagem errada se conserta
     * com um F5; exceção derruba a tela.
     * ⛔ E NÃO se publica a lista de quem votou: num documento anônimo que já expõe
     * `participantUids`, isso revelaria PARTICIPAÇÃO. Um número não identifica ninguém.
     * [[project_email_no_doc_publico]] */
    polls: _arr(t.polls).map(function (poll) {
      if (!poll || typeof poll !== 'object') return poll;
      var copia = {};
      Object.keys(poll).forEach(function (k) { if (k !== 'votes') copia[k] = poll[k]; });
      var mapa = (poll.votes && typeof poll.votes === 'object') ? poll.votes : null;
      copia.voteCount = mapa ? Object.keys(mapa).length : 0;
      copia.votes = {};
      return copia;
    }),

    // ── identidade e exibição ──────────────────────────────────────────────
    name: nome,
    sport: esporte,
    format: String(t.format || ''),
    status: String(t.status || ''),
    isPublic: index.isPublic,
    organizerOnly: index.organizerOnly,
    membersOnly: index.membersOnly,
    isSandbox: index.isSandbox,
    venueName: local,
    venuePlaceId: String(t.venuePlaceId || ''),
    startDate: t.startDate || null,
    endDate: t.endDate || null,
    createdAt: t.createdAt || null,
    updatedAt: t.updatedAt || null,
    finishedAt: t.finishedAt || null,
    autoClosed: t.autoClosed === true,
    tournamentStarted: t.tournamentStarted === true,

    // ── quem manda / quem está dentro (é o que responde "meus torneios") ───
    creatorUid: index.creatorUid,
    adminUids: index.adminUids,
    refereeUids: index.refereeUids,
    coHostUids: _arr(t.coHosts).map(function (c) {
      return String((c && (c.uid || c)) || '');
    }).filter(Boolean),
    // Rascunho reservado à organização: o índice de "meus torneios" não
    // entrega o resumo aos inscritos antes da liberação explícita.
    memberUids: index.memberUids,

    // ── configuração que o cartão mostra ──────────────────────────────────
    enrollmentMode: String(t.enrollmentMode || ''),
    registrationSettings: t.registrationSettings && typeof t.registrationSettings === 'object'
      ? { source: String(t.registrationSettings.source || '') } : null,
    lateEnrollment: t.lateEnrollment || null,
    registrationLimit: (t.registrationLimit != null) ? t.registrationLimit : null,
    ligaSeasonMonths: (t.ligaSeasonMonths != null) ? t.ligaSeasonMonths : null,
    combinedCategories: t.combinedCategories === true,
    categoryNames: categoryNames.slice(0, 24),
    categoryCount: summaryV2Valid ? categoryCount : null,

    // ── CONTAGENS E PROGRESSO: o cálculo sai do aparelho e vem pra cá ─────
    // contagens CRUAS (não são regra: é tamanho de lista)
    participantsCount: fingerprinted
      ? (projectionAvailable && Number.isFinite(Number(H.activeRegistrationsCount)) ? Number(H.activeRegistrationsCount) : null)
      : participantes.length,
    standbyCount: _arr(t.standbyParticipants).length,
    // ── DERIVADOS: vêm das funções do APP (H). Sem elas, NULL — nunca chute ──
    competitorsCount: comp ? comp.people : null,   // _countCompetitors(t).people
    teamsCount: comp ? comp.teams : null,          // _countCompetitors(t).teams
    waitlistCount: (espera != null) ? espera : null, // _waitlistPeopleCount(t)
    ...(summaryV2Valid ? { competitorsCountVersion: 2 } : {}),
    matchesTotal: prog ? prog.total : null,        // _getTournamentProgress(t).total
    matchesDone: prog ? prog.completed : null,
    progressPct: prog ? prog.pct : null,
    hasDraw: prog ? (prog.total > 0) : null,

    // ── mídia: SÓ URL. ⛔ jamais logoData/coverPhotoData (base64) ──────────
    coverUrl: String(t.coverUrl || ''),
    logoUrl: String(t.logoUrl || ''),
    coverMode: t.coverMode === 'photo' ? 'photo' : 'color',
    coverColor: /^#[0-9a-f]{6}$/i.test(t.coverColor || '') ? t.coverColor : '#1f2937',
    coverGradientColor: /^#[0-9a-f]{6}$/i.test(t.coverGradientColor || '') ? t.coverGradientColor : '#0f172a',
    coverGradientEnabled: t.coverGradientEnabled === true,
    coverGradientAngle: Number.isFinite(Number(t.coverGradientAngle))
      ? Math.max(0, Math.min(360, Number(t.coverGradientAngle))) : 135,
    coverGradientBalance: Number.isFinite(Number(t.coverGradientBalance))
      ? Math.max(10, Math.min(90, Number(t.coverGradientBalance))) : 50,
    coverGradientBlend: t.coverGradientBlend == null || t.coverGradientBlend === '' ? null
      : (Number.isFinite(Number(t.coverGradientBlend))
        ? Math.max(0, Math.min(100, Number(t.coverGradientBlend))) : null),
    titleColor: /^#[0-9a-f]{6}$/i.test(t.titleColor || '') ? t.titleColor : '#ffffff',
    dateCardColors: _dateCardColors(t),

    // ── busca no SERVIDOR (hoje ela só acha o que já está na tela) ─────────
    nameLower: index.nameLower,
    tokens: index.tokens
  };
}

/** Índice mínimo usado tanto pelo resumo completo quanto pelo marcador de fallback. */
function summaryIndexFields(t, id) {
  t = t && typeof t === 'object' ? t : {};
  var uniqueUids = function (values) {
    return Array.from(new Set((Array.isArray(values) ? values : []).map(String).filter(Boolean)));
  };
  var creatorUid = String(t.creatorUid || '');
  var name = String(t.name || '').trim();
  var venue = String(t.venueName || t.venue || '').trim();
  var sport = String(t.sport || '').trim();
  var adminUids = _arr(t.adminUids).map(String).filter(Boolean);
  var memberUids = t.organizerOnly === true
    ? uniqueUids(adminUids.concat(creatorUid))
    : t.membersOnly === true
      ? uniqueUids((Array.isArray(t.memberUids) ? t.memberUids : []).concat(adminUids, creatorUid))
      : uniqueUids(t.memberUids);
  return {
    id: String(id || t.id || ''),
    creatorUid: creatorUid,
    adminUids: adminUids,
    memberUids: memberUids,
    refereeUids: _arr(t.refereeUids).map(String).filter(Boolean),
    isPublic: t.isPublic === true && t.organizerOnly !== true,
    organizerOnly: t.organizerOnly === true,
    membersOnly: t.membersOnly === true,
    isSandbox: t.isSandbox === true,
    nameLower: _semAcento(name).toLowerCase(),
    tokens: _tokens([name, venue, sport])
  };
}

/** Os campos do documento completo que MUDAM o resumo. Fora daqui, não regrava. */
var CAMPOS_QUE_IMPORTAM = [
  'name', 'sport', 'format', 'status', 'isPublic', 'organizerOnly', 'membersOnly', 'isSandbox', 'venueName', 'venue',
  'venuePlaceId', 'startDate', 'endDate', 'createdAt', 'updatedAt', 'finishedAt',
  'autoClosed', 'tournamentStarted', 'creatorUid', 'coHosts', 'adminUids', 'memberUids', 'refereeUids',
  'enrollmentMode', 'registrationSettings', 'lateEnrollment', 'registrationLimit', 'ligaSeasonMonths',
  'combinedCategories', 'categories', 'participants', 'placeholderReservations',
  'waitlist', 'standbyParticipants', 'matches', 'rounds', 'groups', 'phases',
  'coverUrl', 'logoUrl', 'coverMode', 'coverColor', 'coverGradientColor', 'coverGradientEnabled',
  'coverGradientAngle', 'coverGradientBalance', 'coverGradientBlend', 'titleColor', 'dateCardColors'
];

/**
 * O resumo mudou entre duas versões do documento? Evita regravar o resumo a cada
 * placar/mexida que não altera nada do que a tela inicial mostra — sem isto, um
 * torneio ao vivo geraria escrita a cada ponto.
 */
function summaryMudou(antes, depois, id, H) {
  var a = buildSummary(antes, id, H);
  var b = buildSummary(depois, id, H);
  if (!a && !b) return false;
  if (!a || !b) return true;
  return JSON.stringify(a) !== JSON.stringify(b);
}

/** Root roster/category buckets that invalidate fingerprinted projections. */
function summaryRootBucketsMudaram(antes, depois) {
  var fields = ['participants', 'waitlist', 'standbyParticipants', 'placeholderReservations',
    'monarchWaitlist', 'categories', 'categoryDefinitions'];
  return fields.some(function (field) {
    return JSON.stringify(antes?.[field] ?? null) !== JSON.stringify(depois?.[field] ?? null);
  });
}

/** Monta `H` a partir do `window` do shim (servidor) ou do navegador (teste).
 *  ⛔ Se alguma função faltar, o campo correspondente sai NULL — de propósito. */
function helpersDe(win) {
  win = win || (typeof window !== 'undefined' ? window : null) || {};
  var H = {};
  if (typeof win._getTournamentProgress === 'function') H.progress = function (t) {
    if (typeof win._isContinuousClassificationTournament === 'function' &&
        win._isContinuousClassificationTournament(t) && typeof win._tournamentGamesPlan === 'function') {
      var plan = win._tournamentGamesPlan(t);
      if (plan && plan.totalPlanned > 0) return {
        total: plan.totalPlanned, completed: plan.totalDone, pct: plan.pct
      };
    }
    return win._getTournamentProgress(t);
  };
  if (typeof win._countCompetitors === 'function') H.competitors = function (t) { return win._countCompetitors(t); };
  if (typeof win._waitlistPeopleCount === 'function') H.waitlistPeople = function (t) { return win._waitlistPeopleCount(t); };
  return H;
}

module.exports = { buildSummary: buildSummary, summaryMudou: summaryMudou, helpersDe: helpersDe,
  canonicalCounts: canonicalCounts, validarHelpers: validarHelpers, helpersComInscricoes: helpersComInscricoes,
  summaryIndexFields: summaryIndexFields, summaryRootBucketsMudaram: summaryRootBucketsMudaram,
  CAMPOS_QUE_IMPORTAM: CAMPOS_QUE_IMPORTAM };
