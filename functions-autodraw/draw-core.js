// draw-core.js — roda a lógica de sorteio do cliente dentro do Node (Cloud Function).
//
// Os arquivos em ./vendor/ são cópias EXATAS dos arquivos do app (sincronizadas
// por copy-vendor.js no predeploy). Eles são escritos como `window.X = function`
// + `function X(){}`. Aqui montamos um `window` global e os carregamos, expondo
// o MESMO dispatcher de sorteio que o app usa (window._generateNextRound).
//
// Resultado: o autoDraw server-side gera rodadas IDÊNTICAS às do cliente —
// Rei/Rainha (grupos de 4, parceiros rotativos AB×CD/AC×BD/AD×BC), duplas,
// equilíbrio, categorias, folgas justas, desempates. Nada de stub 1×1.

// ── Shim de ambiente browser ────────────────────────────────────────────────
// Em Node, propriedades de `global` são acessíveis como identificadores nus,
// então `window = global` faz `window._x = ...` virar global `_x` (que é como
// os arquivos do cliente resolvem referências cruzadas entre si).
const g = globalThis;
if (!g.window) g.window = g;

/* ⛔⛔⛔ A MARCA DE "ESTOU NO SERVIDOR", e ela existe por ordem do dono (27/set/2026):
 * _"nao pode ser recalculado no cliente. tudo no servidor e nada client side"_.
 *
 * O MOTIVO, medido no mesmo dia: os arquivos da chave rodam nos DOIS lados — o cliente tem a
 * cópia original, o servidor tem a cópia vendorizada. Quando os dois recalculam, os dois podem
 * discordar, e quem olha a tela não tem como saber qual está certo. O dono viu a MESMA tela
 * mostrar uma dupla em "35º, eliminada" e, logo abaixo, a mesma dupla jogando.
 * ⇒ decisão que MUDA QUEM ESTÁ NA CHAVE é do servidor. O cliente pinta o que recebe.
 * ⚠️ `typeof window !== 'undefined'` NÃO serve para distinguir: aqui `window` é `globalThis`,
 * então ele é verdadeiro nos dois lados. Foi por isso que essa separação nunca existiu. */
g.window._SP_SERVIDOR = true;

// i18n mínimo dos geradores de sorteio.
//
// `bui.byeLabel` NÃO é só exibição — é IDENTIDADE DE SLOT. `_autoResolveBye`
// (bracket-logic) e o motor determinístico (chaves-adapter, phases-engine)
// comparam o conteúdo do slot com `_t('bui.byeLabel')` POR IGUALDADE. Sem a
// chave aqui, o `_t` de fallback devolvia a própria chave e o SERVIDOR gravava
// a string crua 'bui.byeLabel' no slot. Dentro da CF ficava consistente (todos
// os sites liam o mesmo valor), mas o CLIENTE resolve pro rótulo pt-BR real —
// então nenhuma folga auto-avançava depois de um sorteio feito na CF: o slot
// seguinte ficava preso em 'TBD' e quem tinha bye sumia da chave.
// Tem que bater EXATAMENTE com js/i18n-pt.js.
const _I18N = { 'label.group': 'Grupo', 'bui.byeLabel': 'BYE (Avança Direto)' };
g.window._t = function (k, v) {
  if (_I18N[k]) return _I18N[k];
  return (v && v.name) ? v.name : k;
};
// Logger stubs (os arquivos chamam window._warn/_log/_error).
g.window._warn = function () {};
g.window._log = function () {};
g.window._error = function () { console.error.apply(console, arguments); };

// Slot operacional editado pelo organizador; compartilhado com o navegador.
require('./vendor/effective-schedule-slot.js');

// ── ITEM 3 · Fase 4 (v4.5.85): resolução de nome VIVO por uid NO SERVIDOR ─────────
// O storage é só-uid (o cliente sanitiza no save). O motor de sorteio (vendored) lê
// p.displayName/p1Name → com entrada só-uid o pool por NOME descarta a pessoa (Liga
// geraria 0 rodadas). O caller (index.js) POPULA _profileNameByUid a partir de
// users/{uid} ANTES do sorteio; _nameForUid resolve dele; _rehydrateEntryNames
// preenche o nome nas entradas EM MEMÓRIA (transiente — o servidor persiste só os
// campos mutados do sorteio, nunca as entradas). Espelha os helpers de store.js.
g.window._profileNameByUid = g.window._profileNameByUid || {};

/* ⭐ 2.2 — CONTEXTO POR INVOCAÇÃO (AsyncLocalStorage).
 *
 * ⛔ O PERIGO, MEDIDO: `window` aqui É o `global` do Node (linha 16-17 deste arquivo), e
 * `index.js:213-214` grava `_profileNameByUid`/`_profByUid` POR REQUISIÇÃO. Num contêiner
 * quente, duas invocações concorrentes disputam esses mapas. E não é dado cosmético: o
 * nome resolvido por `_displayNameForUid` (linha ~79 abaixo) é lido por
 * `phases-engine.js:57` (_asTeam) e `bracket-logic.js:106-107,:143`
 * (_computeMonarchStandings) — ou seja, ele vira a CHAVE da classificação e é PERSISTIDO
 * nos jogos da fase nova. Vazamento entre invocações grava o nome de outro torneio.
 *
 * ⛔ E "simplesmente não pré-carregar" NÃO é a saída: com o mapa vazio, `_displayNameForUid`
 * cai em `storedName` e, como o save do cliente REMOVE o nome de quem tem uid, o próximo
 * fallback é o rótulo "Jogador sem perfil (xxxx)" — que seria GRAVADO nos jogos.
 *
 * ⛔ Nem save/restore de global: com `async` intercalado ele não protege nada e dá falsa
 * segurança. O contexto tem de acompanhar a cadeia assíncrona, e é exatamente isso que o
 * AsyncLocalStorage faz.
 *
 * Quem não abre contexto (autoDraw, drawRound, closeRound) continua lendo o global de
 * sempre — comportamento idêntico ao de antes. */
const { AsyncLocalStorage } = require('node:async_hooks');
const _leagueSeasonCore = require('./league-season-core.js');
const _alsNomes = new AsyncLocalStorage();
const _alsLiga = new AsyncLocalStorage();
g.window._spRodaComNomes = function (nameByUid, profByUid, fn) {
  return _alsNomes.run({ nameByUid: nameByUid || {}, profByUid: profByUid || {} }, fn);
};
g.window._spMapaDeNomes = function () {
  const st = _alsNomes.getStore();
  return (st && st.nameByUid) || g.window._profileNameByUid;
};
g.window._spMapaDePerfis = function () {
  const st = _alsNomes.getStore();
  return (st && st.profByUid) || g.window._profByUid || {};
};
g.window._spRodaLiga = function (ctx, fn) { return _alsLiga.run(ctx || {}, fn); };
g.window._spContextoLiga = function () { return _alsLiga.getStore() || null; };

g.window._nameForUid = function (uid) {
  const mapa = g.window._spMapaDeNomes();
  return (uid && mapa && mapa[uid]) || '';
};

// ── v1.3.52: resolvedores de PERFIL por participante NO SERVIDOR ────────────────────
// O vendor (tournaments-draw/-prep/-categories) chama window._pGender/_pSkillMap/_pBirth/
// _pDefaultCat/_canonGender (migração uid-first do cliente). No servidor NÃO há
// _userProfileCache: o index.js (_enrichParticipantsFromProfiles) já resolveu gênero/skill/
// idade/categoria POR UID e ESCREVEU em p.* ANTES do motor. Então aqui os _p* leem p.* (já
// resolvido). Sem estes, o vendor sincronizado chamaria _pGender indefinido → o sorteio de
// duplas mistas crasharia. Ver [[project_autodraw_server_parity]] / [[project_id_maps_uid_keyed]].
g.window._pGender = function (p) { return (p && typeof p === 'object' && p.gender) || ''; };
g.window._pSkillMap = function (p) { return (p && typeof p === 'object' && p.skillBySport) || null; };
g.window._pBirth = function (p) { return (p && typeof p === 'object' && p.birthDate) || ''; };
g.window._pDefaultCat = function (p) { return (p && typeof p === 'object' && p.defaultCategory) || ''; };
g.window._genderForUid = function () { return ''; };
g.window._skillMapForUid = function () { return null; };
g.window._birthForUid = function () { return ''; };
g.window._defaultCatForUid = function () { return ''; };
g.window._canonGender = function (gRaw) {
  var s = String(gRaw == null ? '' : gRaw).toLowerCase().trim();
  if (s.indexOf('masc') !== -1 || s === 'm' || s === 'male') return 'masculino';
  if (s.indexOf('fem') !== -1 || s === 'f' || s === 'female') return 'feminino';
  return '';
};

// ── v1.2.2: PARIDADE com store.js — _displayNameForUid/_entryDisplayName/_pName ───
// O vendor CHAMA os três (bracket-logic L640/3323/3430/3433/3630, tournaments-categories
// L720), mas o shim não os definia → cada call site caía no seu fallback INLINE, e vários
// terminam em `|| p.p1Uid` (vaza o uid CRU) ou em `|| ''` (a pessoa some das standings).
// Servidor e cliente resolviam nome por regras DIFERENTES. Espelham store.js 1:1 — se mudar
// lá, muda aqui. Ver [[feedback_functions_must_mirror_app]] / [[project_orphan_uid_entries]].
g.window._ORPHAN_UID_LABEL = 'Jogador sem perfil';
g.window._displayNameForUid = function (uid, storedName) {
  if (uid) { var live = g.window._nameForUid(uid); if (live) return live; }
  if (storedName) return storedName;
  return uid ? (g.window._ORPHAN_UID_LABEL + ' (' + String(uid).slice(0, 4) + ')') : '';
};
g.window._isOrphanUid = function (uid) {
  if (!uid || String(uid).indexOf('jog_') === 0) return false;
  return !g.window._nameForUid(uid);
};
g.window._entryDisplayName = function (p) {
  if (p == null) return '';
  if (typeof p === 'string') return p;
  var R = g.window._displayNameForUid;
  if (p.p1Uid || p.p2Uid || (p.p1Name && p.p2Name)) {
    var n1 = R(p.p1Uid, p.p1Name), n2 = R(p.p2Uid, p.p2Name);
    if (n1 && n2) return n1 + ' / ' + n2;
  }
  if (Array.isArray(p.participants) && p.participants.length > 1) {
    return p.participants.map(function (s) {
      return (typeof s === 'string') ? s : R(s && s.uid, s && (s.displayName || s.name));
    }).filter(Boolean).join(' / ');
  }
  return R(p.uid, p.displayName || p.name || '');
};
// _pName do servidor = _entryDisplayName + fallback do caller. O _pNameDisplay (máscara de
// telefone) do cliente é PURO DISPLAY e não existe aqui: o servidor só usa o nome como CHAVE
// de pool/pareamento, e mascarar mudaria a chave sem mudar a identidade.
g.window._pName = function (p, fallback) {
  var fb = (fallback !== undefined && fallback !== null) ? fallback : '';
  if (!p) return fb;
  return g.window._entryDisplayName(p) || fb;
};

g.window._rehydrateEntryNames = function (t, resolve) {
  var R = resolve || g.window._nameForUid;
  var pools = [t && t.participants, t && t.standbyParticipants, t && t.waitlist];
  pools.forEach(function (arr) {
    if (!Array.isArray(arr)) return;
    arr.forEach(function (p) {
      if (!p || typeof p !== 'object') return;
      if (p.p1Uid && !p.p1Name) { var n1 = R(p.p1Uid); if (n1) p.p1Name = n1; }
      if (p.p2Uid && !p.p2Name) { var n2 = R(p.p2Uid); if (n2) p.p2Name = n2; }
      if (p.p1Name || p.p2Name) {
        if (!p.displayName) p.displayName = [p.p1Name, p.p2Name].filter(Boolean).join(' / ');
        if (!p.name) p.name = p.displayName;
      } else if (p.uid && !p.displayName) {
        var n = R(p.uid); if (n) { p.displayName = n; if (!p.name) p.name = n; }
      }
      if (Array.isArray(p.participants)) p.participants.forEach(function (s) {
        if (s && typeof s === 'object' && s.uid && !s.displayName) { var sn = R(s.uid); if (sn) { s.displayName = sn; if (!s.name) s.name = sn; } }
      });
    });
  });
  return t;
};

// ── lateEnrollment POR FASE (espelha store.js) ───────────────────────────────
// O motor vendored (bracket-logic.js) chama window._expandFormationAllowed pra decidir se
// forma novo confronto a partir da lista de espera. Sem estes helpers no shim, o guard
// `typeof === 'function'` era falso e o servidor auto-formava SEMPRE, ignorando o modo
// "Suplentes Apenas"/"Fechadas". Agora o servidor honra o valor EFETIVO da fase corrente.
g.window._effectiveLateEnrollment = function (t) {
  if (!t) return undefined;
  var ph = (Array.isArray(t.phases) && t.phases[t.currentPhaseIndex || 0]) || null;
  return (ph && ph.lateEnrollment) || t.lateEnrollment;
};
g.window._expandFormationAllowed = function (t) {
  var v = g.window._effectiveLateEnrollment(t);
  return v !== 'standby' && v !== 'closed';
};

// Carrega a lógica real do cliente (ordem: deps cross-file antes de quem as consome).
// identity-core: cânone de identidade por uid (_participantUids/_memberUidByName/_idMap*/
// _entryHasVip). Extraído do store.js em jul/2026 EXATAMENTE por isto: o store.js não carrega
// no servidor (toca document no load), e espelhar as funções aqui criaria uma 2ª versão do
// código — o bug de versão que a canonização quer matar. Agora é UM arquivo só, vendored.
g.window.ScoreplaceParticipantIdentity = require('./vendor/participant-identity.js');
g.window.ScoreplaceCourtOccupancy = require('./vendor/court-occupancy.js');
require('./vendor/next-match.js');
require('./vendor/group-alternation.js');
g.window.ScoreplaceWaitlist = require('./vendor/waitlist.js');
g.window.ScoreplaceStandings = require('./vendor/standings.js');
// index.js também importa este módulo antes de criar `window`. Nesse primeiro
// require o CommonJS fica em cache sem instalar os aliases globais; um segundo
// require aqui não executa o módulo de novo e o primeiro placar Rei/Rainha cai
// ao ordenar a classificação. Instale os aliases a partir do contrato exportado.
const _standingsCore = require('./vendor/standings-core.js');
Object.assign(g.window, {
  _standingsCompare: _standingsCore.standingsCompare,
  _standingsCompareConfig: _standingsCore.standingsCompareConfig,
  _standingsBuildH2H: _standingsCore.buildH2H,
  _standingsOrdemChave: _standingsCore.buildOrdemChave,
  _standingsExplain: _standingsCore.explainTiebreakers,
  _standingsTbPoints: _standingsCore.tiebreakPointsOfMatch
});
g.window.ScoreplaceTeamCompetition = require('./vendor/team-competition.js');
g.window.ScoreplaceRealtimeFreshness = require('./vendor/realtime-freshness.js');
g.window._isRemoteFirestoreSnapshot = g.window.ScoreplaceRealtimeFreshness.isRemoteSnapshot;
require('./vendor/identity-core.js');
require('./vendor/phase-grid-plan.js');
require('./vendor/participant-slot-core.js');
require('./vendor/schedule-poll.js');      // grade estimada: só o núcleo puro é chamado pela CF
require('./vendor/team-formation.js');     // convite de dupla: máquina pura compartilhada
require('./vendor/waitlist-core.js');            // cânone da LISTA DE ESPERA (3 storages) —
                                                // _removeFromWaitlist é chamada pelo motor ao formar
                                                // grupo Rei/Rainha a partir da espera. Sem isto ela não
                                                // existia no servidor e o tardio ficava na espera pra sempre.
require('./vendor/gender-ratio-core.js');       // PROPORÇÃO de gênero do sorteio equilibrado —
                                                // o mesmo módulo do cliente decide a divisão dos
                                                // grupos aqui. Sem ele o motor cairia no caminho
                                                // sem proporção e o servidor sortearia por regra
                                                // DIFERENTE da do app ([[feedback_functions_must_mirror_app]]).
require('./vendor/persist-core.js');            // _cleanUndefined + _computeAdminEmails/Uids/MemberUids
                                                // — o boundary de escrita (o que a drawRound grava
                                                // tem de sair pela MESMA regra do cliente)
require('./vendor/sport-rules.js');             // SPORT_RULES — dep de format2 (allowsSingles/teamSize)
require('./vendor/match-day.js');               // dia operacional compartilhado com TV
require('./vendor/tournaments-utils.js');       // _isLigaFormat, _calcNextDrawDate
require('./vendor/tournaments.js');             // _countCompetitors/_waitlistPeopleCount — as
                                                // contagens que o CARTÃO mostra. O resumo TEM que
                                                // usar ESTAS (medido: cópia divergia em 10/28).
require('./vendor/tournaments-categories.js');  // _displayCategoryName, _sortCategoriesBySkillOrder, _getParticipantCategories, _participantInCategory
require('./vendor/format2.js');                 // FORMAT2.normalize/compileToPhases (precisa de SPORT_RULES)
require('./vendor/tournament-titles.js');      // resolvedor único de títulos para encerramento
require('./vendor/super-eight-core.js');        // ciclo individual de oito atletas
require('./vendor/bracket-model.js');           // _appendCanonicalColumn
require('./vendor/bracket-logic.js');           // _computeStandings, _generateNextRound, geradores
require('./vendor/bracket-policy.js');          // _bracketPolicy — contrato de política, ainda sem alterar o desenho legado
require('./vendor/chaves.js');                  // _chaves — desenho determinístico: chave = f(N, formato)
require('./vendor/chaves-adapter.js');          // _chavesAdapter — desenho → matches (id ESTRUTURAL) + tardio
require('./vendor/phases-engine.js');           // _phasesEngine.generatePhase/storePhase
// Helpers do SORTEIO INICIAL (_buildPhase0Cfg/_buildPhase0Pool/_formDoublesTeams/
// _buildDoubleElimBracket/_buildRepechageDoubleElim/_applyMixedOriginCategories). O arquivo
// tem DOM, mas só dentro de funções que o servidor nunca chama — no load é limpo.
require('./vendor/tournaments-draw.js');
// checkPowerOf2/checkOddEntries/_diagnoseAll/_soloMoveOut — mesma regra: DOM só dentro de
// funções que o servidor não chama. Dep de draw-decisions (o núcleo do pow2 lê checkPowerOf2).
require('./vendor/tournaments-draw-prep.js');
// _applyDrawDecisions + os núcleos PUROS extraídos dos handlers de painel. É o que permite
// o servidor APLICAR a decisão do organizador ao elenco com a MESMA função do cliente.
require('./vendor/draw-decisions.js');
require('./vendor/wo-log.js');

// ── W.O. no servidor: mesmos auxiliares do cliente, sem DOM ─────────────────
// `wo-core.js` é vendored da tela. Estes adaptadores só fornecem as dependências
// de armazenamento que antes viviam em store.js (que não pode ser carregado no Node).
// A decisão e a mutação continuam no motor compartilhado, nunca numa cópia da CF.
g.window._woHistGet = function (t, who) {
  if (!t || !t.woHistory || who == null) return undefined;
  var k = g.window._idMapKey(t, who);
  if (k.uid && t.woHistory[k.uid] != null) return t.woHistory[k.uid];
  return k.name ? t.woHistory[k.name] : undefined;
};
g.window._woHistSet = function (t, who, meta) {
  if (!t || who == null) return;
  if (!t.woHistory) t.woHistory = {};
  var k = g.window._idMapKey(t, who);
  var next = {}; var source = (meta && typeof meta === 'object') ? meta : {};
  for (var field in source) if (Object.prototype.hasOwnProperty.call(source, field)) next[field] = source[field];
  if (k.uid) {
    ['name', 'originalTeam', 'partner', 'replacedBy'].forEach(function (field) { delete next[field]; });
    t.woHistory[k.uid] = next;
    if (k.name && k.name !== k.uid && t.woHistory[k.name] != null) delete t.woHistory[k.name];
  } else if (k.name) {
    if (!next.name) next.name = k.name;
    t.woHistory[k.name] = next;
  }
};
g.window._woHistDel = function (t, who) {
  if (!t || !t.woHistory || who == null) return;
  var k = g.window._idMapKey(t, who);
  if (k.uid) delete t.woHistory[k.uid];
  if (k.name) delete t.woHistory[k.name];
};
g.window._getStandbyPool = function (t) {
  if (!t) return [];
  var sp = Array.isArray(t.standbyParticipants) ? t.standbyParticipants : [];
  var wl = Array.isArray(t.waitlist) ? t.waitlist : [];
  var key = function (p) {
    var u = typeof g.window._participantUids === 'function' ? g.window._participantUids(p) : (p && p.uid ? [p.uid] : []);
    return u.length ? 'u:' + u.slice().sort().join('+') : 'n:' + g.window._pName(p);
  };
  var seen = new Set(sp.map(key)), pool = sp.slice();
  wl.forEach(function (w) { var k = key(w); if (k !== 'n:' && !seen.has(k)) { seen.add(k); pool.push(w); } });
  return pool;
};
// Fluxos Liga/Rei-Rainha que exigem escolha visual não são aplicados por adivinhação.
// O callable devolve ligaDelegated para a tela solicitar a escolha explícita depois.
g.window._ligaPickFill = function () {};
require('./vendor/wo-core.js');
// _applyResultToTournament (fecho de rodada no servidor re-aplica o placar DEFERIDO que fechou
// a rodada). DOM só em funções que o servidor não chama (live-scoring/TV) — no load é limpo.
require('./vendor/bracket-ui.js');
require('./vendor/liga-substitution.js');

// Sanity: o dispatcher precisa ter sido exposto (v2.3.91+ do cliente).
if (typeof g.window._generateNextRound !== 'function') {
  throw new Error('[draw-core] window._generateNextRound ausente — vendor/bracket-logic.js desatualizado (precisa expor o dispatcher).');
}
// Sanity: o configurador canônico de formato.
if (!g.window.FORMAT2 || typeof g.window.FORMAT2.compileToPhases !== 'function') {
  throw new Error('[draw-core] window.FORMAT2.compileToPhases ausente — vendor/format2.js desatualizado ou SPORT_RULES não carregou.');
}
if (!g.window._phasesEngine || typeof g.window._phasesEngine.generatePhase !== 'function') {
  throw new Error('[draw-core] window._phasesEngine.generatePhase ausente — vendor/phases-engine.js desatualizado.');
}

// ── Competição por times sobre a classificatória ────────────────────────────
// A classificatória continua sendo de DUPLAS dentro de cada categoria. Times são
// uma camada de pontuação sobre esses confrontos: uma dupla recebe um ID canônico
// de time, mas nunca deixa de ser dupla nem troca de categoria. Isso precisa
// acontecer no servidor, após formar as duplas e antes de gerar os jogos; fazer
// no cliente permitiria que duas telas atribuíssem a mesma dupla a times distintos.
function assignCompetitionTeamsAtInitialDraw(t, rawConfig) {
  if (t && t.fmt2 && t.fmt2.classifAtiva === false) {
    return { ok: true, config: { enabled: false } };
  }
  const win = g.window;
  const core = win.ScoreplaceTeamCompetition;
  const cfg = core && typeof core.normalize === 'function' ? core.normalize(rawConfig) : null;
  if (!cfg || !cfg.enabled) return { ok: true, config: cfg };

  const entries = (Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {}))
    .filter(function (entry) { return entry && typeof entry === 'object'; });
  const isDouble = function (entry) {
    // `_entryTeamMembers` prepara nomes para a UI e pode devolver [] quando o
    // sanitizador remove nomes de perfis com UID. Para esta regra estrutural,
    // participantes/slots são a evidência canônica, inclusive depois de salvar.
    if (Array.isArray(entry.participants) && entry.participants.length >= 2) return true;
    return !!(entry.p1Uid || entry.p1Name || entry.p1ManualId)
      && !!(entry.p2Uid || entry.p2Name || entry.p2ManualId);
  };
  if (!entries.length || entries.some(function (entry) { return !isDouble(entry); })) {
    // Não inventamos um time para inscrição individual: a regra do produto é que
    // quem representa um time nesta modalidade é uma dupla já formada.
    return { ok: false, reason: 'competition-teams-require-doubles' };
  }

  const wanted = cfg.teamCount;
  const names = Array.isArray(cfg.teamNames) ? cfg.teamNames.map(function (name) { return String(name || '').trim(); }) : [];
  const uniqueNames = new Set(names.map(function (name) { return name.toLocaleLowerCase(); }));
  // ⛔ O botão de times permite montar a estrutura antes de preenchê-la. O sorteio,
  // porém, nunca pode transformar zero, nomes vazios ou homônimos em times fictícios:
  // depois de publicar os confrontos, a tabela ficaria ambígua e não há como saber
  // quem representa quem. A recusa acontece ANTES de qualquer mutação no torneio.
  if (!wanted || names.length !== wanted || names.some(function (name) { return !name; }) || uniqueNames.size !== names.length) {
    return { ok: false, reason: 'competition-team-names-required' };
  }
  // As cores pertencem ao TIME, não ao nome nem à categoria. Persistir o matiz evita
  // que uma nova tela, um novo aparelho ou uma renomeação troquem a identidade visual
  // que foi divulgada no sorteio. A categoria só regula a saturação da mesma cor.
  const TEAM_HUES = [332, 207, 142, 28, 267, 2, 184, 53, 315, 112, 226, 16];
  const previous = Array.isArray(t.competitionTeams) ? t.competitionTeams : [];
  const teams = [];
  const seen = new Set();
  previous.forEach(function (team) {
    const id = team && String(team.id || '').trim();
    if (!id || seen.has(id) || teams.length >= wanted) return;
    seen.add(id);
    teams.push({ id: id, name: names[teams.length], hue: Number(team.hue) || TEAM_HUES[teams.length % TEAM_HUES.length] });
  });
  while (teams.length < wanted) {
    const id = 'team-' + (teams.length + 1);
    if (!seen.has(id)) {
      const ordinal = teams.length + 1;
      seen.add(id); teams.push({ id: id, name: names[ordinal - 1], hue: TEAM_HUES[(ordinal - 1) % TEAM_HUES.length] });
    }
  }
  // Sorteia e distribui por categoria em rodízio. Cada categoria começa em ordem
  // aleatória própria, mas a distribuição fica balanceada (diferença máxima de uma
  // dupla por time dentro da categoria) e não mistura categorias para montar dupla.
  const byCategory = new Map();
  entries.forEach(function (entry) {
    const categories = typeof win._getParticipantCategories === 'function' ? win._getParticipantCategories(entry) : [];
    const category = (categories && categories[0]) || '';
    if (!byCategory.has(category)) byCategory.set(category, []);
    byCategory.get(category).push(entry);
  });
  // Para a competição por times com categorias explícitas, não existe sorteio parcial:
  // cada categoria precisa ter exatamente a quantidade declarada de duplas POR TIME.
  // Ex.: 8 times × (2 Light + 1 Power + 1 Extreme) = 32 duplas no bloco do dia.
  // Sem isto o produto estaria revelando um "Time" que não consegue cumprir sua agenda.
  const configuredCategories = (Array.isArray(t.combinedCategories) ? t.combinedCategories : (Array.isArray(t.categories) ? t.categories : []))
    .map(function (category) { return String(category || '').trim(); }).filter(Boolean);
  const configuredPairs = cfg.schedule && cfg.schedule.pairsPerTeamByCategory || {};
  const hasExplicitCategoryQuotas = Object.keys(configuredPairs).length > 0;
  const categoriesToValidate = configuredCategories.length ? configuredCategories : Array.from(byCategory.keys()).filter(Boolean);
  const pairsRequired = function (category) {
    return Math.max(1, Math.floor(Number(configuredPairs[category]) || 1));
  };
  if (categoriesToValidate.length > 1 || hasExplicitCategoryQuotas) {
    const bad = categoriesToValidate.filter(function (category) {
      return !byCategory.has(category) || byCategory.get(category).length !== teams.length * pairsRequired(category);
    });
    const expectedPairs = categoriesToValidate.reduce(function (total, category) { return total + teams.length * pairsRequired(category); }, 0);
    if (bad.length || entries.length !== expectedPairs) {
      return { ok: false, reason: 'competition-team-category-coverage', details: {
        categories: categoriesToValidate.length, teams: teams.length, pairs: entries.length, expectedPairs: expectedPairs,
        pairsPerTeamByCategory: categoriesToValidate.reduce(function (out, category) { out[category] = pairsRequired(category); return out; }, {}),
        invalidCategories: bad
      } };
    }
  }
  const neonLight = categoriesToValidate.find(function (category) { return /^Fem Light$/i.test(category); });
  const dayPolicy = cfg.schedule && cfg.schedule.originDayPolicy;
  const legacyDayPolicy = ['female-light-enrollment-origin', 'female-light-five-plus-three',
    'female-light-organization-final'].includes(dayPolicy);
  // A geometria e o nome do torneio não escolhem o plano: só a política
  // declarada pelo organizador determina a distribuição das duplas por dia.
  const dayPlanRequired = legacyDayPolicy && teams.length === 8 &&
    categoriesToValidate.length === 6 && neonLight && pairsRequired(neonLight) === 3;
  let pairDayById = null;
  // Pedido do organizador em 19/out: o plano nominal passa a ser editado no app,
  // inclusive no Neon; a antiga exceção 16/8 por origem não pode impedir uma
  // distribuição nova escolhida explicitamente. Mantemos roster e equilíbrio
  // por time/dia como travas do plano operacional.
  const genericDayPlan = cfg.schedule && cfg.schedule.originDayPolicy === 'organizer-pair-days';
  if (genericDayPlan) {
    const schedule = cfg.schedule, assignments = Array.isArray(schedule.pairDayAssignments) ? schedule.pairDayAssignments : [];
    const expectedSnapshot = entries.map(function (entry) {
      return { fixedPairId:String(entry.fixedPairId || ''), categoryId:String(entry.categoryId || '') };
    }).sort(function (a, b) { return a.fixedPairId.localeCompare(b.fixedPairId); });
    const savedSnapshot = (schedule.rosterSnapshot || []).slice().sort(function (a, b) {
      return String(a.fixedPairId || '').localeCompare(String(b.fixedPairId || ''));
    });
    pairDayById = new Map(assignments.map(function (item) { return [String(item.fixedPairId || ''), String(item.day || '')]; }));
    const slots = t.categorySchedule && Array.isArray(t.categorySchedule.slots) ? t.categorySchedule.slots : [];
    const complete = entries.length === assignments.length && pairDayById.size === entries.length &&
      new Set(expectedSnapshot.map(function (item) { return item.fixedPairId; })).size === entries.length &&
      expectedSnapshot.every(function (item) { return item.fixedPairId && item.categoryId; }) &&
      JSON.stringify(savedSnapshot) === JSON.stringify(expectedSnapshot) &&
      categoriesToValidate.every(function (category) {
        const categoryEntries = byCategory.get(category) || [];
        const available = Array.from(new Set(slots.filter(function (slot) { return String(slot.category || '') === category; })
          .map(function (slot) { return String(slot.day || '').slice(0, 10); }))).filter(Boolean);
        return available.length > 0 && available.every(function (day) {
          const count = categoryEntries.filter(function (entry) { return pairDayById.get(String(entry.fixedPairId)) === day; }).length;
          return count > 0 && count % teams.length === 0;
        }) && categoryEntries.every(function (entry) { return available.includes(pairDayById.get(String(entry.fixedPairId))); });
      });
    if (!complete) return { ok:false, reason:'competition-pair-day-plan-invalid' };
  } else if (dayPlanRequired) {
    // ⛔ O 3º par Fem Light joga na sexta, não com os dois pares de quinta.
    // Um roster antigo, um mapa parcial ou mudança de categoria abortam antes
    // de atribuir times/jogos. `fixedPairId` é a identidade da DUPLA canônica.
    const schedule = cfg.schedule || {}, assignments = schedule.pairDayAssignments || [];
    const expectedSnapshot = entries.map(function (entry) {
      return { fixedPairId:String(entry.fixedPairId || ''), categoryId:String(entry.categoryId || '') };
    }).sort(function (a, b) { return a.fixedPairId.localeCompare(b.fixedPairId); });
    const savedSnapshot = (schedule.rosterSnapshot || []).slice().sort(function (a, b) {
      return String(a.fixedPairId || '').localeCompare(String(b.fixedPairId || ''));
    });
    const slots = (t.categorySchedule && t.categorySchedule.slots || [])
      .filter(function (slot) { return String(slot.category || '') === neonLight; })
      .map(function (slot) { return String(slot.day || '').slice(0, 10); });
    const days = Array.from(new Set(slots)).sort();
    pairDayById = new Map(assignments.map(function (item) { return [String(item.fixedPairId || ''), String(item.day || '')]; }));
    const counts = days.map(function (day) { return assignments.filter(function (item) { return String(item.day || '') === day; }).length; });
    const originLabels = new Map((Array.isArray(t.categoryDefinitions) ? t.categoryDefinitions : [])
      .filter(function (definition) { return definition && definition.id && definition.label; })
      .map(function (definition) { return [String(definition.id), String(definition.label)]; }));
    const fivePlusThree = schedule.originDayPolicy === 'female-light-five-plus-three';
    const organizationFinal = schedule.originDayPolicy === 'female-light-organization-final';
    const expectedByOrigin = (byCategory.get(neonLight) || []).map(function (entry) {
      const origin = originLabels.get(String(entry.originCategoryId || '')) || '';
      return { id:String(entry.fixedPairId || ''), origin:origin,
        day:origin === neonLight ? days[0] : /^Masc (Light|Power|Extreme)$/i.test(origin) ? days[1] : '' };
    });
    const originCounts = days.map(function (day) { return expectedByOrigin.filter(function (item) { return item.day === day; }).length; });
    const selectedMarked = expectedByOrigin.filter(function (item) { return item.day === days[1] && pairDayById.get(item.id) === days[1]; }).length;
    const selectedOriginal = expectedByOrigin.filter(function (item) { return item.day === days[0] && pairDayById.get(item.id) === days[1]; }).length;
    // Espelho da seleção determinística apresentada no painel. O servidor
    // confere os IDs escolhidos, não só o total 5+3, antes de sortear jogos.
    const selectedExtraIds = new Set();
    if (fivePlusThree && originCounts[0] === 19 && originCounts[1] === 5) {
      const candidates = expectedByOrigin.filter(function (item) { return item.day === days[0]; })
        .sort(function (a, b) { return a.id.localeCompare(b.id); });
      const seedText = String(t.id || ''), seedStart = 2166136261;
      let seed = seedStart;
      for (let si = 0; si < seedText.length; si++) { seed ^= seedText.charCodeAt(si); seed = Math.imul(seed, 16777619); }
      for (let ci = candidates.length - 1; ci > 0; ci--) {
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        const swap = (seed >>> 0) % (ci + 1), temp = candidates[ci]; candidates[ci] = candidates[swap]; candidates[swap] = temp;
      }
      candidates.slice(0, 3).forEach(function (item) { selectedExtraIds.add(item.id); });
    }
    const originPlanValid = organizationFinal
      ? true // A lista nominal da organização é o plano persistido; não há seleção por origem nem sorteio de dias.
      : fivePlusThree
      ? originCounts[0] === 19 && originCounts[1] === 5 && selectedMarked === 5 && selectedOriginal === 3 &&
        expectedByOrigin.every(function (item) { return item.day && pairDayById.get(item.id) ===
          (item.day === days[1] || selectedExtraIds.has(item.id) ? days[1] : days[0]); })
      : originCounts[0] === 16 && originCounts[1] === 8 &&
        expectedByOrigin.every(function (item) { return item.day && pairDayById.get(item.id) === item.day; });
    if (entries.length !== 64 || expectedSnapshot.some(function (item) { return !item.fixedPairId || !item.categoryId; }) ||
        new Set(expectedSnapshot.map(function (item) { return item.fixedPairId; })).size !== 64 ||
        JSON.stringify(savedSnapshot) !== JSON.stringify(expectedSnapshot) ||
        days.length !== 2 || assignments.length !== 24 || pairDayById.size !== 24 ||
        counts[0] !== 16 || counts[1] !== 8 || !originPlanValid ||
        (!organizationFinal && expectedByOrigin.some(function (item) { return !item.id || !item.day; })) ||
        (byCategory.get(neonLight) || []).some(function (entry) { return !pairDayById.has(String(entry.fixedPairId || '')); }) ||
        assignments.some(function (item) { return !(byCategory.get(neonLight) || []).some(function (entry) { return String(entry.fixedPairId || '') === String(item.fixedPairId || ''); }); })) {
      return { ok:false, reason:'competition-pair-day-plan-invalid' };
    }
  }
  if (cfg.formation === 'manual') {
    t.competitionTeams = teams;
    const known = new Set(teams.map(function (team) { return team.id; }));
    const missing = entries.some(function (entry) { return !known.has(core.teamIdOf(entry)); });
    // Em modo manual, sortear silenciosamente contrariaria a decisão explícita do
    // organizador e deixaria a tabela de times sem dono verificável.
    return missing ? { ok: false, reason: 'competition-teams-unassigned' } : { ok: true, config: cfg };
  }
  // Só passa a expor a lista de times depois que a grade inteira foi validada.
  // Assim uma tentativa rejeitada não deixa estado parcial nem para chamadores
  // diretos (a transação já protege o Firestore, mas a função também é testável pura).
  t.competitionTeams = teams;
  function saturationFor(category) {
    const label = String(category || '').toLocaleLowerCase();
    if (/extreme/.test(label)) return 100;
    if (/power/.test(label)) return 70;
    if (/light/.test(label)) return 40;
    return 70;
  }
  byCategory.forEach(function (categoryEntries, category) {
    const strata = (genericDayPlan || (dayPlanRequired && category === neonLight))
      ? Array.from(new Set(Array.from(pairDayById.values()))).sort().map(function (day) {
          return categoryEntries.filter(function (entry) { return pairDayById.get(String(entry.fixedPairId)) === day; });
        }) : [categoryEntries];
    strata.forEach(function (group) {
      for (let i = group.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const temp = group[i]; group[i] = group[j]; group[j] = temp;
      }
      group.forEach(function (entry, index) {
        const team = teams[index % teams.length];
        const saturation = saturationFor(category);
        if (genericDayPlan || (dayPlanRequired && category === neonLight)) entry.competitionPlayDay = pairDayById.get(String(entry.fixedPairId));
        entry.competitionTeamId = team.id;
        entry.competitionTeamHue = team.hue;
        entry.competitionTeamSaturation = saturation;
        entry.competitionTeamColor = 'hsl(' + team.hue + ' ' + saturation + '% 52%)';
      });
    });
  });
  return { ok: true, config: cfg };
}

// ── Entry point ─────────────────────────────────────────────────────────────
// Gera a próxima rodada de uma Liga/Ranking IN-PLACE em `t`, exatamente como o
// poller do cliente (_fireLigaAutoDraw). Retorna { ok, roundIndex, matchCount }
// ou { ok:false, reason }.
//
// scheduledTime: Date do horário agendado desta rodada (vira t.lastAutoDrawAt).
function generateLigaRound(t, scheduledTime) {
  const win = g.window;
  // v4.5.85 (ITEM 3 · Fase 4): rehidrata nomes por uid ANTES de tudo (standings seeding L76
  // e _generateNextRound leem p.displayName). _profileNameByUid já populado pelo caller.
  if (typeof win._rehydrateEntryNames === 'function') win._rehydrateEntryNames(t);
  // A rodada pertence à fase classificatória atual, não ao texto legado em
  // `t.format`. Isso impede que um cron continue sorteando depois da transição
  // para eliminatórias e também permite uma classificação canônica em torneio
  // multi-fase cujo rótulo de topo nunca foi "Liga".
  if (!_leagueSeasonCore.isLeagueFormat(t)) {
    return { ok: false, reason: 'not-liga' };
  }

  // Conta participantes ativos (espelha _fireLigaAutoDraw / _getActiveLigaPlayers).
  const allParts = Array.isArray(t.participants)
    ? t.participants
    : Object.values(t.participants || {});
  const activeParts = allParts.filter(function (p) {
    if (typeof p !== 'object' || !p) return true;
    return p.ligaActive !== false;
  });
  if (activeParts.length < 2) {
    return { ok: false, reason: 'fewer-than-2-active' };
  }

  const hasExistingDraw = Array.isArray(t.rounds) && t.rounds.length > 0;

  if (!hasExistingDraw) {
    // Primeiro sorteio: embaralha participantes e semeia standings (espelha
    // exatamente o ramo hasExistingDraw=false de _fireLigaAutoDraw no cliente).
    const seeded = allParts.slice();
    for (let si = seeded.length - 1; si > 0; si--) {
      const sj = Math.floor(Math.random() * (si + 1));
      const tmp = seeded[si]; seeded[si] = seeded[sj]; seeded[sj] = tmp;
    }
    t.standings = seeded.map(function (p) {
      const name = typeof p === 'string' ? p : (p.displayName || p.name || '');
      const entry = { name: name, points: 0, wins: 0, losses: 0, pointsDiff: 0, played: 0 };
      if (typeof p === 'object' && p && typeof win._getParticipantCategories === 'function') {
        const pcs = win._getParticipantCategories(p);
        if (pcs && pcs.length > 0) { entry.category = pcs[0]; entry.categories = pcs; }
      }
      return entry;
    });
    t.rounds = [];
    t.status = 'active';
    t.drawVisibility = t.drawVisibility || 'public';
  } else {
    // Rodadas seguintes: auto-aprova resultados pendentes (se o helper existir).
    if (typeof win._autoApprovePendingResults === 'function') {
      win._autoApprovePendingResults(t);
    }
  }

  const beforeLen = Array.isArray(t.rounds) ? t.rounds.length : 0;

  // O dispatcher histórico ainda consulta `t.format` para escolher o gerador. A
  // autoridade já é a fase acima; aqui projetamos somente durante a chamada a
  // etiqueta que esse dispatcher antigo espera e a restauramos antes de gravar.
  // Assim um torneio multi-fase não precisa mentir permanentemente sobre o seu
  // formato de topo para uma classificação canônica gerar a rodada.
  const hadFormat = Object.prototype.hasOwnProperty.call(t, 'format');
  const previousFormat = t.format;
  const projectCurrentPhaseAsLeague = Array.isArray(t.phases) &&
    (!win._isLigaFormat || !win._isLigaFormat(t));
  if (projectCurrentPhaseAsLeague) t.format = 'Liga';
  try {
    // O MESMO dispatcher do cliente: round_robin / rei_rainha / padrão, por categoria.
    win._generateNextRound(t);
  } finally {
    if (projectCurrentPhaseAsLeague) {
      if (hadFormat) t.format = previousFormat;
      else delete t.format;
    }
  }

  const afterLen = Array.isArray(t.rounds) ? t.rounds.length : 0;
  if (afterLen <= beforeLen) {
    return { ok: false, reason: 'no-round-generated' };
  }

  const newRound = t.rounds[t.rounds.length - 1];
  const realMatches = (newRound && newRound.matches || []).filter(function (m) {
    return !m.isSitOut && !m.isBye;
  });
  if (realMatches.length === 0) {
    return { ok: false, reason: 'zero-real-matches' };
  }

  const stamp = (scheduledTime instanceof Date ? scheduledTime : new Date()).toISOString();
  t.lastAutoDrawAt = stamp;
  t.updatedAt = new Date().toISOString();

  return {
    ok: true,
    firstDraw: !hasExistingDraw,
    roundIndex: t.rounds.length - 1,
    roundNumber: t.rounds.length,
    matchCount: realMatches.length,
    totalInRound: (newRound.matches || []).length,
  };
}

// ── CÂNONE DE FORMATO NO SERVIDOR: fmt2 → topLevel + phases ──────────────────
// Decisão do dono (jul/2026): "os cânones rodam em CF, disparados pelo app — assim evita
// cada usuário rodar uma função diferente com app desatualizado".
//
// POR QUE ISTO É O FURO PRINCIPAL (mais que o sorteio em si): `compileToPhases` roda hoje
// no SALVAR do cliente (create-tournament.js:5229, format2-ui.js:827) e GRAVA `t.phases[]` +
// os campos top-level (`format`/`gruposCount`/`ligaRoundFormat`/…) no doc. Um app velho
// compila com um format2 velho e grava o doc JÁ ERRADO — aí qualquer sorteio, mesmo o do
// servidor, executaria fielmente a config errada. Mover só o sorteio não fecha o buraco.
//
// O QUE DESTRAVA: o cliente também persiste a config CRUA em `t.fmt2`
// (create-tournament.js:5232). Ou seja, `t.phases` é DERIVADO e reproduzível a partir do
// `fmt2` — o servidor recompila do intent e ignora o que o app velho compilou.
//
// LEGADO: torneio sem `t.fmt2` não tem intent suficiente para ser recompilado. Ainda assim,
// ele é projetado no schema atual de fases de forma lossless: acrescenta `kind` + o detalhe
// classification/elimination, sem refazer jogos, rodadas, grupos, placares ou inventar fmt2.
//
// ⚠️ SÓ CHAMAR NA FASE 0 SEM CHAVE. Recompilar no meio do torneio destruiria estado de fase
// (currentPhaseIndex/_phaseMaterialized). O guard é do caller — ver `canRecompile`.
//
// Espelha create-tournament.js:5229-5236 (a MESMA ordem de escrita). Se mudar lá, muda aqui.
function compileFromFmt2(t, opts) {
  opts = opts || {};
  const win = g.window;
  if (!t || !t.fmt2 || typeof t.fmt2 !== 'object') {
    if (!t || !win.FORMAT2 || typeof win.FORMAT2.projectLegacyPhases !== 'function') {
      return { ok: false, reason: 'no-fmt2' };
    }
    try {
      const projected = win.FORMAT2.projectLegacyPhases(t);
      t.phases = projected.phases;
      if (Number.isInteger(projected.currentPhaseIndex)) t.currentPhaseIndex = projected.currentPhaseIndex;
      return { ok: true, legacy: true, migrated: projected.changed, phases: projected.phases.length, format: t.format };
    } catch (e) {
      return { ok: false, reason: 'legacy-projection-failed', error: String(e && e.message || e) };
    }
  }
  try {
    // Em torneios antigos, formacaoDupla podia ser "sorteio" mesmo quando a
    // inscrição efetiva já era em equipes. O campo só ganhou esse significado
    // depois: o valor persistido em enrollmentMode preserva a regra histórica.
    const legacyTeams = t.enrollmentMode === 'teams' && Number(t.teamSize) === 2 &&
      (t.format === 'Liga' || t.format === 'Fase de Grupos' || t.format === 'Fase de Grupos + Eliminatórias');
    const fmt2Intent = legacyTeams && t.fmt2.formacaoDupla !== 'manual'
      ? Object.assign({}, t.fmt2, { formacaoDupla: 'manual' }) : t.fmt2;
    const out = win.FORMAT2.compileToPhases(fmt2Intent, {
      sport: opts.sport || t.sport,
      categories: t.combinedCategories || [],
      resultEntry: t.resultEntry,
      lateEnrollment: t.lateEnrollment,
    });
    Object.assign(t, out.topLevel);
    t.phases = out.phases;
    // `fmt2` é o intent — re-normalizado pelo compilador; regrava a forma canônica.
    t.fmt2 = out.cfg;
    if (t.format === 'Fase de Grupos') { t.ligaRoundFormat = 'standard'; t.ligaDrawMode = 'standard'; }
    return { ok: true, phases: out.phases.length, format: t.format, summary: win.FORMAT2.summary(out.cfg) };
  } catch (e) {
    // Sem fallback silencioso (espelha o cliente: aborta em vez de sortear formato errado).
    return { ok: false, reason: 'compile-failed', error: String(e && e.message || e) };
  }
}

// "Já tem chave?" — a MESMA definição que o cliente usa (tournaments-draw.js:1174 e o
// contrato do CLAUDE.md): matches OU rounds OU groups com conteúdo. Nada além disso.
// É a régua do sorteio: quem responde true já foi sorteado.
function hasDrawnBracket(t) {
  if (!t) return false;
  return (Array.isArray(t.matches) && t.matches.length > 0)
    || (Array.isArray(t.rounds) && t.rounds.length > 0)
    || (Array.isArray(t.groups) && t.groups.length > 0);
}

// Rótulos de TODOS os competidores REPRESENTADOS na chave desenhada (matches p1/p2 + team1/team2,
// jogadores de grupo, rounds Suíço/Liga). Usado pra achar inscrito de `t.participants` que ficou
// FORA da chave — o caso da dupla FORMADA depois do sorteio: ela entra em participants (não na
// espera) e nenhuma função de integração tardia (que lê waitlist/_lateJoin) a enxergava.
function bracketLabels(t) {
  const win = g.window;
  const s = new Set();
  const add = (x) => { const l = (x && (x.displayName || x.name)) || (typeof x === 'string' ? x : ''); if (l) s.add(String(l)); };
  try {
    const all = (typeof win._collectAllMatches === 'function') ? (win._collectAllMatches(t) || []) : (t.matches || []);
    all.forEach(function (m) {
      if (!m) return;
      add(m.p1); add(m.p2);
      if (Array.isArray(m.team1)) m.team1.forEach(add);
      if (Array.isArray(m.team2)) m.team2.forEach(add);
    });
  } catch (e) {}
  try { (t.groups || []).forEach(function (gr) { (gr && (gr.players || gr.participants) || []).forEach(add); }); } catch (e) {}
  return s;
}

// Recompilar o FORMATO é seguro SÓ antes de existir chave (fase 0 intocada). Depois disso o
// doc carrega estado de fase que a recompilação atropelaria. É pergunta DIFERENTE de "já tem
// chave?" — por isso são duas funções.
//
// ⚠️ v1.2.29 — `_phaseMaterialized` NÃO pode ser testado com `!= null`. O RESET do sorteio
// (`_clearTournamentDraw`, tournaments-draw.js:111) grava `t._phaseMaterialized = 0` como
// estado LIMPO, e `0 != null` é TRUE. Resultado: todo torneio já resetado uma vez era lido
// como "já sorteado" e a CF recusava com 'already-drawn' PRA SEMPRE — com matches/rounds/
// groups todos em zero (relatado em staging: "sorteio travado, diz que outro organizador já
// sorteou; sou o único organizador"). Pior: o gate do CLIENTE conta só matches/rounds/groups,
// então ele nem pedia re-sorteio — os dois lados discordavam do que é "ter chave", que é
// exatamente a divergência que esta canonização existe pra matar.
// Se a fase 0 tivesse MESMO sido materializada, haveria matches/rounds/groups — o
// `hasDrawnBracket` já cobre. Aqui só interessa fase POSTERIOR (> 0).
function canRecompile(t) {
  if (!t) return false;
  if (hasDrawnBracket(t)) return false;
  if ((t.currentPhaseIndex || 0) > 0) return false;
  if ((t._phaseMaterialized || 0) > 0) return false;
  return true;
}

// ── SORTEIO INICIAL NO SERVIDOR (Etapa 3) ────────────────────────────────────
// Espelha o TRECHO DO MOTOR de `generateDrawFunction` (tournaments-draw.js:1539-1642) —
// e SÓ ele. Tudo que vem ANTES lá é UI/ESCOLHA e FICA NO CLIENTE: gates de re-sorteio,
// diálogos e os painéis de resolução (pow2 / resto / sem-dupla / ímpar).
//
// ⚠️ CORREÇÃO (v1.2.29) — a versão anterior deste comentário dizia que "esses painéis já
// gravam a decisão no doc (p2Resolution/oddResolution/incompleteResolution), então o
// servidor só LÊ o que o organizador decidiu". ISSO ERA FALSO e foi a causa da quebra que
// a v1.2.28 reverteu. O que os painéis gravam é o MODO; o ELENCO (quem foi pra espera /
// quem saiu / quem ficou sem dupla) era mutado só EM MEMÓRIA e persistia de CARONA no
// delta do `_commitInitialDraw` — de propósito (v4.5.7 tirou o sync() porque ele
// clobberava a chave). Sem o commit do cliente, esse delta some e o servidor lê o elenco
// VELHO: 35 inscritos → chave de 32 com 14 BYEs.
//
// COMO É AGORA: o cliente manda o PACOTE DE DECISÕES (`opts.decisions`, contrato em
// docs/sorteio-ciclo-decisoes.md §5) e o servidor APLICA com `_applyDrawDecisions`
// (vendor/draw-decisions.js) — as MESMAS funções que os painéis chamam — sobre o doc
// FRESCO, dentro da transação, ANTES do motor. Escolha = UI = cliente;
// aplicação + sorteio = cânone = CF.
//
// ⚠️ NÃO faz o commit: quem chama decide como persistir (o cliente usa _commitInitialDraw,
// um delta atômico sobre o doc fresco — ver project_concurrency_safe_saves). Aqui só muta
// `t` em memória e devolve o que mudou.
//
function repeatedMemberInPair(entries, resolveName) {
  const normalize = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  for (const entry of entries || []) {
    if (!entry || typeof entry !== 'object') continue;
    const first = String(entry.p1Uid || entry.p1ManualId || entry.p1Name || '');
    const second = String(entry.p2Uid || entry.p2ManualId || entry.p2Name || '');
    if (!first || !second) continue;
    if ((entry.p1Uid && entry.p2Uid && entry.p1Uid === entry.p2Uid) ||
        (entry.p1ManualId && entry.p2ManualId && entry.p1ManualId === entry.p2ManualId)) {
      return String(entry.p1Name || entry.p2Name || 'mesmo cadastro');
    }
    // UID e inscrição manual podem ser duas fichas da mesma pessoa. Um nome
    // igual nesse par é ambíguo: não publicar a dupla até corrigir a inscrição.
    // Dois UIDs distintos são identidades comprovadas e podem ser homônimos.
    if (!entry.p1Uid || !entry.p2Uid) {
      const a = entry.p1Uid && resolveName ? resolveName(entry.p1Uid) || entry.p1Name : entry.p1Name;
      const b = entry.p2Uid && resolveName ? resolveName(entry.p2Uid) || entry.p2Name : entry.p2Name;
      if (normalize(a) && normalize(a) === normalize(b)) return String(a || b);
    }
  }
  return '';
}

// PRÉ-CONDIÇÃO: `canRecompile(t)` — sem chave ainda. Chamar com chave existente é
// re-sorteio, que é decisão do organizador no cliente (project_draw_once_canonical_order).
function hasSoleByeAdvancement(t, res) {
  if (!res || res.matchCount !== 0) return false;
  const matches = (t && t.matches || []).filter(m => m && (m.phaseIndex || 0) === 0);
  return matches.length === 1 && matches[0].isBye === true;
}

function drawInitial(t, opts) {
  opts = opts || {};
  const win = g.window;
  if (!t) return { ok: false, reason: 'no-tournament' };
  // "Já sorteado?" usa a régua do SORTEIO (hasDrawnBracket) — a mesma do cliente. Usar
  // canRecompile aqui (que também barra estado de FASE) foi o bug da v1.2.29: torneio
  // resetado tem _phaseMaterialized=0 e era recusado com 'already-drawn' sem ter chave.
  if (hasDrawnBracket(t)) return { ok: false, reason: 'already-drawn' };

  // Nome vivo por uid antes do motor (storage é só-uid; o motor lê nome). Espelha a
  // linha 1331 do cliente. O caller popula _profileNameByUid.
  if (typeof win._rehydrateEntryNames === 'function') win._rehydrateEntryNames(t);

  // ── PACOTE DE DECISÕES ────────────────────────────────────────────────────────────
  // Aplica ao ELENCO o que o organizador escolheu nos painéis, com as MESMAS funções que
  // os painéis usam, sobre o doc FRESCO. Tem que rodar ANTES de qualquer leitura de
  // elenco (formação de duplas / pool / cfg) — é o passo que faltava e que fez o servidor
  // sortear o elenco velho. Ver docs/sorteio-ciclo-decisoes.md.
  let _decisions = null;
  if (opts.decisions && typeof win._applyDrawDecisions === 'function') {
    _decisions = win._applyDrawDecisions(t, opts.decisions).applied;
  }

  // Suíço-pow2 (Opção B): NÃO recusa mais — é tratado ABAIXO, depois da formação de duplas
  // (as duplas entram COMO ESTÃO no Suíço). Ver project_draw_canonization_cf_phase23_deferred.

  const _E0 = win._phasesEngine;
  if (t.fmt2) {
    const error=win.FORMAT2.qualificationError(t.fmt2,t.combinedCategories,cat=>win.ScoreplaceSuperEight.categoryPopulation(t,cat),t.sport);
    if (error) return {ok:false,reason:'invalid-qualification',message:error};
  }
  const grid=t.scheduleWindow?.interleavedPlan;
  if (grid?.schema===2) {
    try {
      const actual=win.ScoreplaceSuperEight.rotationRoster(t);
      const cats=t.combinedCategories?.length ? t.combinedCategories : [''];
      const count=cat=>actual.filter(player=>!cat || player.categories[0]===cat || !player.categories.length && cats.length===1).length;
      if (cats.some((cat,i)=>count(cat)!==grid.capacities?.[i]))
        throw new Error('O número de inscritos mudou. Atualize as vagas e gere novamente a grade antes do sorteio.');
      win.ScoreplacePhaseGridPlan.assertPlan(t,grid,t.scheduleWindow.days,win);
    }
    catch (error) { return {ok:false,reason:'invalid-phase-grid',message:error.message}; }
  }
  const _cfg0 = win._buildPhase0Cfg(t);
  _cfg0.maxDrawOperations = require('./write-plan').TETO_OPERACOES;

  // Rei/Rainha é MODO INDIVIDUAL (parceiros rotativos) — nunca duplas fixas. Sem esta
  // trava, uma fase Rei/Rainha num torneio de dupla juntava 2 duplas num "time de 4"
  // (bug do Confra). Espelha as linhas 1547-1548. Ver project_rei_rainha_is_drawmode_not_format.
  const _isMon0 = !!(_cfg0 && (_cfg0.reiRainha === true || _cfg0.drawMode === 'rei_rainha'))
    || !!(win._isMonarchFormat && win._isMonarchFormat(t));
  // Pareamento rotativo (inclusive dupla sorteada por rodada) recebe PESSOAS no
  // motor de Liga. Pré-formar duplas aqui escondia o atleta ímpar do gerador:
  // cinco inscritos viravam duas duplas + um avulso sem folga registrada.
  const _rotatingEntries0 = !!(t.rulesContractVersion >= 2 && _cfg0 && _cfg0.kind === 'classification' &&
    _cfg0.classification && (_cfg0.classification.partnerRotation === 'groups' || (_cfg0.classification.partnerRotation === 'unique_8' && (_cfg0.classification.rotationCategoryRules || _cfg0.classification.groupCategoryRules || _cfg0.classification.rotationAllowRepeatPartners != null)) ||
    (_cfg0.classification.pairing && _cfg0.classification.pairing.entryMode === 'rotate')));

  let _ts0 = (_isMon0 || _rotatingEntries0) ? 1 : (parseInt(t.teamSize, 10) || 1);
  const _enr0 = t.enrollmentMode || t.enrollment || 'individual';
  if (!_isMon0 && !_rotatingEntries0 && win._isTeamEnrollMode(_enr0) && _ts0 < 2) _ts0 = 2;

  let _allMale = 0;
  if (_ts0 > 1) {
    if (!t.teamOrigins) t.teamOrigins = {};
    const _f0 = win._formDoublesTeams(
      Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {}),
      _ts0, t.teamOrigins, t._drawBalanceMode, t);
    t.participants = _f0.participants;
    _allMale = _f0.allMaleCount || 0;   // o cliente TOASTA isto; aqui volta no retorno
    const repeated = repeatedMemberInPair(t.participants, win._nameForUid);
    if (repeated) return { ok: false, reason: 'Dupla inválida: ' + repeated +
      ' aparece nos dois lugares. Corrija as inscrições antes do sorteio.' };
    if (t.mixedPairingSeparated && _enr0 === 'misto' && _ts0 === 2 && typeof win._applyMixedOriginCategories === 'function') {
      win._applyMixedOriginCategories(t, t.participants);
    }
  }

  const _competitionTeams = assignCompetitionTeamsAtInitialDraw(t, _cfg0 && _cfg0.teamCompetition);
  if (!_competitionTeams.ok) return _competitionTeams;

  /*
   * SORTEIO ESTRUTURADO ≠ chave fixa.
   *
   * A estrutura pede o MESMO calendário de adversários em todas as categorias,
   * mas a ordem dos times que alimenta esse calendário deve nascer de novo a
   * cada sorteio. Antes o motor ordenava `team-1`, `team-2`... em toda chamada:
   * os seis grupos ficavam alinhados, porém TODO novo sorteio repetia os mesmos
   * confrontos. Guardamos a permutação somente nesta cfg em memória (não é uma
   * decisão persistida nem um rótulo de time) e ela é compartilhada por todas
   * as categorias produzidas abaixo. [[regression_structured_draw_is_random_per_draw]]
   */
  if (_cfg0 && _cfg0.teamCompetition && _competitionTeams.config
    && _competitionTeams.config.schedule && _competitionTeams.config.schedule.enabled
    && _competitionTeams.config.schedule.mode === 'structured') {
    const _structuredTeamOrder = (t.competitionTeams || [])
      .map(function (team) { return team && String(team.id || '').trim(); }).filter(Boolean);
    for (let i = _structuredTeamOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = _structuredTeamOrder[i]; _structuredTeamOrder[i] = _structuredTeamOrder[j]; _structuredTeamOrder[j] = temp;
    }
    _cfg0.teamCompetition = Object.assign({}, _cfg0.teamCompetition, {
      structuredTeamOrder: _structuredTeamOrder
    });
  }

  // ── Classificatória por rodadas + eliminatória: monta a fase 0 e gera a primeira rodada
  // com a MESMA função vendorada que
  // o cliente roda. DEPOIS da formação de duplas (entram COMO ESTÃO), ANTES do reset/
  // generatePhase da fase 0. `p2Resolution:'swiss'` é somente entrada legada.
  if (t.classificationTransition || t.p2Resolution === 'swiss') {
    if (!t.classificationTransition) {
      t.classificationTransition = { rounds: t.swissRounds || null, pairing: { strategy: 'ranking_clusters', entryMode: 'fixed', rematchPolicy: 'exhaust_cluster_before_repeat' } };
    }
    if (typeof win._buildClassificationRoundsDraw !== 'function') return { ok: false, reason: 'classification-rounds-builder-missing' };
    const _sw = win._buildClassificationRoundsDraw(t);
    return { ok: true, format: t.format, native: true, matchCount: _sw.roundMatches, sitOuts: _sw.sitOuts, allMaleCount: _allMale };
  }

  // Reset do storage stale da fase 0 (generatePhase/storePhase reescrevem).
  t.matches = []; delete t.groups; delete t.rounds; delete t.standings;
  t.currentPhaseIndex = 0; t.currentStage = null; delete t._phaseMaterialized;
  if (!t.drawVisibility) t.drawVisibility = 'public';
  // v1.3.73: o SORTEIO limpa a presença de quem ENTROU na chave, mas PRESERVA a de quem foi pro
  // resto/lista de espera (estava presente antes → continua presente, primeiro na fila). Regra do
  // dono. Fonte única vendorada (win._clearPresenceKeepWaitlist); fallback = clear total.
  if (typeof win._clearPresenceKeepWaitlist === 'function') win._clearPresenceKeepWaitlist(t);
  else { t.checkedIn = {}; t.absent = {}; }

  const _pool0 = _cfg0?.classification?.partnerRotation === 'groups'
    ? win.ScoreplaceSuperEight.rotationRoster(t) : win._buildPhase0Pool(t, _isMon0, _ts0);
  // A decisão da primeira folga usa o elenco efetivamente sorteado (já com
  // duplas formadas). O hook roda dentro da transação do sorteio; a mesma escrita
  // publica confrontos e recibo, e um retry reutiliza o recibo do documento fresco.
  if (_cfg0 && _cfg0.politicaDaChave === 'sobra_unica') {
    const _policy = win._bracketPolicy;
    if (!_policy || typeof _policy.prepareTournamentSurplusDecision !== 'function') {
      throw new Error('contrato de decisão da sobra indisponível');
    }
    _cfg0._prepareSurplusDecision = function ({ scope, eligible }) {
      return _policy.prepareTournamentSurplusDecision(t, scope, eligible);
    };
  }
  const _built0 = _E0.generatePhase(_pool0, _cfg0, {
    t: t, idPrefix: 'p0-' + (opts.idStamp || Date.now()),
    isVip: function (e) { return win._entryHasVip(t, e); },
    catOf: function (e) {
      const c = (typeof win._getParticipantCategories === 'function') ? win._getParticipantCategories(e) : [];
      return (c && c[0]) || '';
    }
  });

  // Liga/Suíço: generatePhase já escreveu t.rounds/t.standings (storage NATIVO).
  if (_built0 && _built0.appliedToT) {
    t._canonicalDraw = true; t.status = 'active';
    /* A resposta de sorteio alimenta histórico e mensagens. A fallback não pode
     * tratar BYE como jogo só porque a rodada veio de um formato/registro legado:
     * folga e BYE são ambos marcadores, nunca partidas. */
    const _roundMatches = t.storageCanonico === true
      ? (t.matches || []).filter(function (m) { return m && (m.phaseIndex || 0) === (t.currentPhaseIndex || 0); })
      : (t.rounds && t.rounds[0] && t.rounds[0].matches || []);
    const _lrc = (_built0.roundMatchCount != null) ? _built0.roundMatchCount
      : _roundMatches.filter(function (m) { return m && !m.isSitOut && !m.isBye; }).length;
    const _lso = _roundMatches.filter(function (m) { return m && m.isSitOut; }).length;
    t.updatedAt = new Date().toISOString();
    return { ok: true, native: true, format: t.format, matchCount: _lrc, sitOuts: _lso, allMaleCount: _allMale, decisions: _decisions };
  }

  // Eliminatória / Grupos / Rei-Rainha: matches flat taggeados na fase 0 via storePhase.
  const _r0 = _E0.storePhase(t, 0, _built0);
  // storePhase pode FALHAR (ex.: 'no-entrants' — split por categoria não casou ninguém).
  // NUNCA tratar como sucesso: era isso que dava "diz que sorteou mas não mostra chave".
  if (!_r0 || !_r0.ok) return { ok: false, reason: 'store-failed', error: (_r0 && _r0.error) || 'motor vazio' };

  if (_built0.needsDoubleElim && typeof win._buildDoubleElimBracket === 'function') {
    win._buildDoubleElimBracket(t);
    (t.matches || []).forEach(function (m) { if (m.phaseIndex == null) m.phaseIndex = 0; });
  }
  if (_built0.needsRepechageDoubleElim && typeof win._buildRepechageDoubleElim === 'function') {
    const _metas0 = (_built0.repMetaByCat && _built0.repMetaByCat.length) ? _built0.repMetaByCat : [_built0.repMeta];
    _metas0.forEach(function (mm) { win._buildRepechageDoubleElim(t, mm); });
    (t.matches || []).forEach(function (m) { if (m.phaseIndex == null) m.phaseIndex = 0; });
  }
  t._canonicalDraw = true; t.status = 'active';
  t.updatedAt = new Date().toISOString();
  /* REGRESSÃO: formatos de chave/grupo materializam BYE e, em bases legadas,
   * também folga em `matches`. O retorno alimenta toast/histórico: só confronto
   * real é jogo, portanto marcadores não podem inflar `matchCount`. */
  const _realFlatMatchCount = (t.matches || []).filter(function (m) {
    return m && !m.isSitOut && !m.isBye;
  }).length;
  return { ok: true, native: false, format: t.format, matchCount: _realFlatMatchCount, allMaleCount: _allMale, decisions: _decisions };
}

// v1.2.57: INTEGRAÇÃO DE TARDIOS no SERVIDOR (cânone-no-servidor, dono 17/jul). Roda as MESMAS
// funções vendoradas que o cliente rodava em bracket.js ao abrir o bracket (isOrg):
//   • _createExtraGamesFromWaitlist  → Eliminatória Simples (avulsos + DUPLAS já formadas, v1.2.56)
//   • _integrateLateDuplas           → Dupla Eliminatória
//   • _expandMonarchFromWaitlist     → Rei/Rainha (novos grupos)
// São MUTUAMENTE EXCLUSIVAS por guarda de formato — no máximo uma age. O cliente só DISPARA;
// a mutação + persistência vivem aqui (project_canon_runs_on_server). NÃO faz o commit — quem
// chama (a CF) persiste via _applyWriteBoundary/tx.set. Idempotente: sem tardio a integrar,
// tudo volta 0 e `changed=false` (a CF não grava). PRÉ-CONDIÇÃO: já tem chave (hasDrawnBracket).
function integrateLateEntries(t, opts) {
  opts = opts || {};
  const win = g.window;
  if (!t) return { ok: false, reason: 'no-tournament' };
  if (!hasDrawnBracket(t)) return { ok: false, reason: 'no-bracket' }; // sorteio ainda não feito

  // Nome vivo por uid antes de formar duplas/rótulos (storage é só-uid; o motor lê nome).
  if (typeof win._rehydrateEntryNames === 'function') win._rehydrateEntryNames(t);
  // v1.3.162 (dono: "marcelo x luigi esta duplicado ... jogo 7 e 8"): ANTES de qualquer decisão,
  // repõe a identidade dos jogos que nasceram sem uid. Sem isso as checagens de "já está na chave"
  // e de "confronto já existe" são cegas — foi assim que o MESMO confronto entrou duas vezes, um
  // com uid e rótulo cru, outro com rótulo resolvido e uid nulo. [[project_uid_identity_canon_locked]]
  try { if (typeof win._stampMissingMatchUids === 'function') win._stampMissingMatchUids(t); }
  catch (e) { win._error && win._error('[integrateLate] stampUids:', e); }

  // ⛔ NUNCA RE-SORTEAR (regra do dono, 2026-07-24): entrada tardia SÓ pode transformar um BYE já
  // sorteado num confronto (bye→jogo real), NUNCA re-sortear os confrontos já publicados. O
  // caminho é ADITIVO — `_placeLateEntriesSurgically` (bye-fill) abaixo. O antigo bloco de
  // RE-SEMEADURA DO FRESH foi REMOVIDO: ele re-sorteava a chave inteira ("tá re-sorteando tudo,
  // isso não pode ocorrer"). Ver project_bye_rep_auto_resolution / project_late_entry_never_redraws.

  // ══════════════════════════════════════════════════════════════════════════
  // ENTRADA TARDIA = APPEND + RECALCULAR  (v1.5.6 — substitui a cirurgia)
  //
  // Antes daqui viviam ~1.250 linhas operando o grafo vivo à mão:
  // _fillRepFillWithLateDuplas, _createExtraGamesFromWaitlist, _integrateLateDuplas
  // (cascata Tier 1/2/3), _placeLateEntriesSurgically, _ensureLowerLandingForLate,
  // _repropagateDecided, _syncLowerBracket, _dedupMatchesByUid, a "porta"
  // superior→inferior. Elas existiam porque o id do jogo era cunhado com Date.now():
  // sem id derivável, recalcular órfãos TODOS os resultados, e só restava remendar.
  // Remendo de grafo tem combinatória infinita — quebrou ao vivo em 4 versões
  // seguidas (1.5.2→1.5.5) no torneio de casais.
  //
  // Com id ESTRUTURAL (p0-VC-R1-P3) o problema deixa de existir: o tardio entra no
  // FIM da ordem do sorteio, a chave é redesenhada do zero, e cada resultado volta
  // pro seu jogo sozinho. Ver js/views/chaves.js + chaves-adapter.js.
  //
  // Grupos, Liga/Suíço e Rei/Rainha NÃO passam por aqui — têm caminho próprio.
  // ══════════════════════════════════════════════════════════════════════════
  let extra = 0, duplas = 0, duplasTier = 0, dissolved = 0, monarch = 0, repfill = 0;
  let placed = 0, propostas = 0, aplicadas = []; const recusas = [];
  /* instante ESTÁVEL desta operação: usado por quem grava proposta pendente, para que repetir a
   * transação não produza um documento diferente a cada tentativa.
   * ⛔ Quem chama de dentro de uma transação PASSA o seu (`opts.agora`). O `new Date()` aqui é só o
   * caminho de fora de transação; dentro dela, criar hora própria é o defeito que isto evita. */
  const _agoraDaOperacao = (opts && opts.agora) ? String(opts.agora) : new Date().toISOString();

  // Quem pode entrar agora. NÃO reimplementar aqui: o coletor é o MESMO que o
  // caminho de Grupos usa (`window._collectLateCandidates`, tournaments-draw.js).
  //
  // Este ponto já teve um coletor próprio, mais fraco — lia só
  // `standbyParticipants + waitlist`. Com isso o ÓRFÃO DE ROSTER (quem foi marcado
  // ausente antes do sorteio e ficou em `t.participants`, fora da chave, sem passar
  // pela espera) voltou a ser invisível: marcar presença nele não gerava jogo
  // nenhum. É literalmente o bug ao vivo de 25/jul que a v1.5.2 já tinha corrigido
  // do outro lado. Perdia junto as outras regras pagas caras — presença por MEMBRO
  // (não pelo nome combinado da dupla), "SOLO sem parceiro não é competidor em
  // torneio de duplas", e a idempotência por `_lateAlreadyIntegrated`.
  // Ver [[feedback_unify_dual_entry_points]] e [[project_formed_pair_roster_orphan]].
  function _poolEspera() {
    if (typeof win._collectLateCandidates !== 'function') return [];
    return (win._collectLateCandidates(t) || []).map(function (x) { return x && x.e; }).filter(Boolean);
  }

  try {
    const A = win._chavesAdapter;
    if (A && typeof A.integrarTardiosElim === 'function') {
      // Sem filtro extra aqui de propósito: presença, "já está na chave", competidor
      // válido e idempotência já são aplicados DENTRO do coletor canônico. Repetir a
      // checagem com outros helpers foi como as duas versões divergiram.
      const pend = _poolEspera();
      if (pend.length) {
        const r = A.integrarTardiosElim(t, pend, {
          agora: _agoraDaOperacao,
          phaseIndex: t.currentPhaseIndex || 0,
          /* só a callable de decisão do organizador liga isto; o caminho automático nunca */
          decisaoDoOrganizador: !!(opts && opts.decisaoDoOrganizador),
          /* a decisão vale para UMA linha; sem isto, confirmar uma redesenharia as outras */
          linhaDaDecisao: (opts && opts.linhaDaDecisao != null) ? String(opts.linhaDaDecisao) : null,
          /* ⛔ quem a decisão nomeia. Sem isto o adapter veria a espera inteira e poria o tardio de
           * outra linha dentro desta. */
          assinaturasDaDecisao: (opts && Array.isArray(opts.assinaturasDaDecisao)) ? opts.assinaturasDaDecisao.map(String) : null
        });
        placed = r.aplicados || 0;
        /* ⛔⛔ PROPOSTA PENDENTE CONTA COMO MUDANÇA. Na chave de FOLGA o tardio não entra — a chave
         * não é mexida — então `aplicados` fica 0 e nenhum outro contador se move. Sem somar isto ao
         * `changed` lá embaixo, o gravador conclui "nada mudou" e a proposta escrita no torneio é
         * DESCARTADA: o organizador nunca fica sabendo que alguém está esperando. */
        propostas = r.propostas || 0;
        aplicadas = Array.isArray(r.assinaturasAplicadas) ? r.assinaturasAplicadas.slice() : [];
        (r.recusados || []).forEach(function (x) { recusas.push(x); });
        // CADASTRO: quem entrou na chave deixa de ser espera e vira INSCRITO.
        // Sem isto o tardio jogava mas seguia aparecendo na Lista de Espera (bug
        // real do Confra, jul/2026).
        (r.entrantes || []).forEach(function (p) {
          const nome = String((p && (p.displayName || p.name)) || p);
          // A espera não é removida por rótulo: vaga manual tem manualParticipantId e
          // pode mudar de nome. Nome só é fallback para documento legado sem identidade.
          const chaveEspera = (p && typeof p === 'object' && (p.uid || p.manualParticipantId)) || nome;
          t.participants = t.participants || [];
          const ja = t.participants.some(function (x) {
            // O espelho do elenco e a espera têm de usar a MESMA identidade. Só comparar
            // `nome` deixava de inserir manual-a se manual-b homônimo já estivesse no elenco.
            const chaveX = (x && typeof x === 'object' && (x.uid || x.manualParticipantId)) || String((x && (x.displayName || x.name)) || x);
            return chaveX === chaveEspera;
          });
          if (!ja) t.participants.push(p);
          // _removeFromWaitlistByKey entende uid/manualParticipantId e só então nome
          // legado. Não voltar para _removeFromWaitlist(nome): ele remove homônimos.
          if (typeof win._removeFromWaitlistByKey === 'function') { try { win._removeFromWaitlistByKey(t, chaveEspera); } catch (e) {} }
          else {
            const fora = function (arr) {
              return (arr || []).filter(function (x) {
                const chaveX = (x && typeof x === 'object' && (x.uid || x.manualParticipantId)) || String((x && (x.displayName || x.name)) || x);
                return chaveX !== chaveEspera;
              });
            };
            t.standbyParticipants = fora(t.standbyParticipants);
            t.waitlist = fora(t.waitlist);
          }
          if (typeof win._markLateIntegrated === 'function') { try { win._markLateIntegrated(t, p); } catch (e) {} }
        });
      }
    }
  } catch (e) { win._error && win._error('[integrateLate] recalc:', e); }

  // GRUPOS (e qualquer fase que NÃO seja eliminatória) continuam no caminho antigo:
  // o motor de chaves determinístico cobre Eliminatória Simples e Dupla — só. Entrar
  // tardio num grupo é outro problema (encaixar a pessoa num grupo e gerar os jogos
  // do round-robin dela), não o de re-cabear um grafo de mata-mata. Sem esta guarda,
  // remover a cirurgia quebrava a entrada tardia em Grupos, que nunca esteve em causa.
  const _temElim = (t.matches || []).some(function (m) {
    return m && (m.bracket === 'main' || m.bracket === 'upper' || m.bracket === 'lower' || m.bracket === 'grand');
  });
  if (!_temElim) {
    try {
      if (typeof win._placeLateEntriesSurgically === 'function') {
        placed += win._placeLateEntriesSurgically(t) || 0;
      }
    } catch (e) { win._error && win._error('[integrateLate] grupos:', e); }
  }

  // Rei/Rainha tem expansão própria (grupos de 4), fora do motor de chaves.
  try { monarch = win._expandMonarchFromWaitlist(t) || 0; } catch (e) { win._error && win._error('[integrateLate] monarch:', e); }

  // Saneamento da espera: quem já está num GRUPO não pode seguir na lista.
  let wlClean = 0;
  try { if (typeof win._sanitizeWaitlistVsGroups === 'function') wlClean = win._sanitizeWaitlistVsGroups(t) || 0; }
  catch (e) { win._error && win._error('[integrateLate] sanitizeWaitlist:', e); }
  // Saneamento irmão (v1.7.73): folga de INATIVO só é de quem está inativo. Quem reativou
  // (foi pra fila ou voltou a jogar) não pode seguir listado em "Desativados".
  try { if (typeof win._sanitizeSitOutsVsRoster === 'function') wlClean += win._sanitizeSitOutsVsRoster(t) || 0; }
  catch (e) { win._error && win._error('[integrateLate] sanitizeSitOuts:', e); }

  const redrawn = placed, healed = 0, dedup = 0, lowLand = 0;

  const changed = (extra > 0 || duplas > 0 || dissolved > 0 || monarch > 0 || repfill > 0 || redrawn > 0 || dedup > 0 || healed > 0 || wlClean > 0 || lowLand > 0 || propostas > 0);
  if (changed) {
    try { if (typeof win._computeMemberUids === 'function') win._computeMemberUids(t); } catch (e) {}
    /* ⛔ O MESMO INSTANTE DA OPERAÇÃO, não uma hora nova. Esta função roda DENTRO da transação, e o
     * Firestore repete a transação quando há disputa: com `new Date()` aqui, cada tentativa gravaria
     * um `updatedAt` diferente, então duas tentativas da MESMA operação produzem documentos
     * diferentes — e quem compara "mudou?" por carimbo passa a ver mudança que não houve. */
    t.updatedAt = _agoraDaOperacao;
  }
  // `placed` NO RETORNO (v1.3.146): antes o contador do fallback (`redrawn`) NÃO era devolvido —
  // por isso o diag do dono mostrou `changed:true` com tudo 0 e o redraw passou despercebido.
  // Todo caminho que muda a chave TEM de aparecer no retorno.
  // `recusas` NO RETORNO: quando o recálculo é recusado (cruzar potência de 2 com
  // jogo já disputado), o organizador precisa SABER e decidir — lista de espera ou
  // refazer descartando. Engolir em silêncio foi o pecado da 1.5.x.
  return { ok: true, changed: changed, extra: extra, duplas: duplas, duplasTier: duplasTier, dissolved: dissolved, monarch: monarch, repfill: repfill, placed: redrawn, wlClean: wlClean, lowLand: lowLand, propostas: propostas, assinaturasAplicadas: aplicadas, recusas: recusas };
}

// ── FORMAR dupla na LISTA DE ESPERA + INTEGRAR, ATÔMICO no servidor (CF-only). Espelha
// _formLateJoinDupla (bracket.js) mas PURO: tira os 2 avulsos de standby/waitlist, empurra a dupla
// _lateJoin, marca presença dos 2, e INTEGRA na chave (integrateLateEntries) — tudo numa passada.
// O cliente só dispara e reflete o doc devolvido. opts: {key1, key2, nowTs}; chave é
// uid, manualParticipantId ou nome legado, nessa ordem.
function formLatePairCore(t, opts) {
  const win = g.window;
  if (!t) return { ok: false, reason: 'no-tournament' };
  const key1 = String((opts && opts.key1) || ''), key2 = String((opts && opts.key2) || '');
  const nowTs = (opts && opts.nowTs) || 1;
  if (!key1 || !key2 || key1 === key2) return { ok: false, reason: 'bad-keys' };
  if (typeof win._rehydrateEntryNames === 'function') { try { win._rehydrateEntryNames(t); } catch (e) {} }
  const _keysOf = function (p) {
    const uid = (typeof p === 'object' ? (p.uid || '') : '');
    const manualId = (typeof p === 'object' ? (p.manualParticipantId || '') : '');
    const nm = (win._pName ? win._pName(p, '') : (typeof p === 'string' ? p : (p && (p.displayName || p.name)) || ''));
    // REGRESSÃO: formar dupla tardia usava o rótulo do manual. Renomear o card depois do
    // render deixava a Function sem encontrar a vaga. UID/manualId são estáveis; nome só
    // mantém a leitura de entradas antigas — inclusive uma aba web já aberta antes desta
    // versão, que ainda envia nome. A ordem é a do contrato novo; aceitar os três evita que
    // uma publicação interrompa o gesto iniciado na versão anterior.
    return [uid, manualId, nm].filter(Boolean);
  };
  const _pull = function (key) {
    const stores = [t.standbyParticipants, t.waitlist];
    for (let s = 0; s < stores.length; s++) {
      const arr = stores[s]; if (!Array.isArray(arr)) continue;
      for (let i = 0; i < arr.length; i++) {
        const p = arr[i];
        if (p && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name)) continue; // já é dupla
        if (_keysOf(p).indexOf(key) !== -1) { arr.splice(i, 1); return p; }
      }
    }
    return null;
  };
  const a = _pull(key1), b = _pull(key2);
  if (!a || !b) { // rollback do que tirou
    if (!Array.isArray(t.standbyParticipants)) t.standbyParticipants = [];
    if (a) t.standbyParticipants.push(a);
    if (b) t.standbyParticipants.push(b);
    return { ok: false, reason: 'not-found' };
  }
  const _nm = function (p) { return ((win._pName ? win._pName(p, '') : (p && (p.displayName || p.name)) || '') || (typeof p === 'object' ? (p.displayName || p.name) : p) || ''); };
  const an = _nm(a), bn = _nm(b);
  if (!Array.isArray(t.standbyParticipants)) t.standbyParticipants = [];
  const duplicate = repeatedMemberInPair([{ p1Uid: a && a.uid, p1ManualId: a && a.manualParticipantId,
    p1Name: an, p2Uid: b && b.uid, p2ManualId: b && b.manualParticipantId, p2Name: bn }], win._nameForUid);
  if (duplicate) {
    t.standbyParticipants.push(a, b);
    return { ok: false, reason: 'duplicate-member', name: duplicate };
  }
  if (typeof win._ensureEnrollSeqs === 'function') { try { win._ensureEnrollSeqs(t); } catch (e) {} }
  const _sqA = (typeof a === 'object' && a && a.enrollSeq != null) ? a.enrollSeq : null;
  const _sqB = (typeof b === 'object' && b && b.enrollSeq != null) ? b.enrollSeq : null;
  /* ⛔⛔ O IDENTIFICADOR DE QUEM NÃO TEM CONTA ATRAVESSA A DUPLA (25/set/2026).
   * O desfazer, logo abaixo, LÊ `p1ManualId`/`p2ManualId` — e ninguém os gravava: medido, 4
   * leitores e ZERO escritores no programa inteiro. Formar dupla tardia e desfazer APAGAVA a
   * identidade de quem entrou sem conta; a pessoa voltava só com o nome. Mesma trilha do nº de
   * inscrição, que já atravessa aqui, e mesma correção feita na formação de dupla do servidor
   * (functions/pair-core.js) — os dois escritores são irmãos, e consertar um só deixaria o outro.
   * ⚠️ Quem TEM conta não carrega o campo: a conta é a identidade. */
  var _midA = (typeof a === 'object' && a && !a.uid) ? (a.manualParticipantId || '') : '';
  var _midB = (typeof b === 'object' && b && !b.uid) ? (b.manualParticipantId || '') : '';
  var _novaDupla = { p1Name: an, p1Uid: (typeof a === 'object' ? (a.uid || '') : ''), p2Name: bn, p2Uid: (typeof b === 'object' ? (b.uid || '') : ''), p1Seq: _sqA, p2Seq: _sqB, displayName: an + ' / ' + bn, name: an + ' / ' + bn, _lateJoin: true };
  if (_midA) _novaDupla.p1ManualId = _midA;
  if (_midB) _novaDupla.p2ManualId = _midB;
  t.standbyParticipants.push(_novaDupla);
  if (!t.checkedIn || typeof t.checkedIn !== 'object') t.checkedIn = {};
  [a, b].forEach(function (m) {
    const _mUid = (m && typeof m === 'object') ? (m.uid || '') : '';
    const _mName = (typeof m === 'string') ? m : (m && (m.displayName || m.name)) || '';
    const _mKey = _mUid || _mName;
    if (_mKey) { t.checkedIn[_mKey] = nowTs; if (t.absent && t.absent[_mKey] != null) delete t.absent[_mKey]; }
  });
  t.updatedAt = new Date().toISOString();
  let integrated = null;
  try { integrated = integrateLateEntries(t, {}); } catch (e) { win._error && win._error('[formLatePair] integrate:', e); }
  return { ok: true, formed: an + ' / ' + bn, integrated: integrated };
}

// ── DESFAZER dupla da LISTA DE ESPERA, ATÔMICO (CF-only). Espelha _splitLateDupla PURO: acha a
// dupla nos 2 stores (standby/waitlist) por identidade de MEMBRO (uid||nome) e reparte em 2 solos.
// opts: {id1, id2}. id2 vazio = casa pelo nome inteiro (compat). Membro manual usa seu
// manualParticipantId; nome só é fallback de dupla legada sem identidade estável.
function splitLatePairCore(t, opts) {
  const win = g.window;
  if (!t) return { ok: false, reason: 'no-tournament' };
  const id1 = String((opts && opts.id1) || ''), id2 = (opts && opts.id2 != null) ? String(opts.id2) : '';
  const _isDupla = function (p) { return p && typeof p === 'object' && (p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name); };
  const _want = id2 ? [id1, id2].filter(Boolean).sort() : null;
  const _byMembers = function (p) {
    if (!_isDupla(p) || !_want) return false;
    /* REGRESSÃO: o card tardio mandava a identidade manual, mas este leitor só comparava o
     * nome. Um renomeio entre a renderização e o clique fazia o ✕ falhar em silêncio. */
    const gg = [String(p.p1Uid || p.p1ManualId || p.p1Name || ''), String(p.p2Uid || p.p2ManualId || p.p2Name || '')].filter(Boolean).sort();
    return gg.length === _want.length && gg.every(function (v, i) { return v === _want[i]; });
  };
  const _byName = function (p) { return _isDupla(p) && ((win._pName ? win._pName(p, '') : (p.displayName || p.name)) === id1 || (p.displayName || p.name) === id1); };
  let arr = null, idx = -1;
  ['standbyParticipants', 'waitlist'].forEach(function (k) {
    if (idx !== -1 || !Array.isArray(t[k])) return;
    let i = t[k].findIndex(_want ? _byMembers : _byName);
    if (i === -1 && _want) i = t[k].findIndex(_byName);
    if (i !== -1) { arr = t[k]; idx = i; }
  });
  if (idx === -1) return { ok: false, reason: 'not-found' };
  const e = arr[idx];
  const _dn1 = e.p1Uid ? (win._displayNameForUid ? win._displayNameForUid(e.p1Uid, e.p1Name) : (e.p1Name || e.p1Uid || '')) : null;
  const _dn2 = e.p2Uid ? (win._displayNameForUid ? win._displayNameForUid(e.p2Uid, e.p2Name) : (e.p2Name || e.p2Uid || '')) : null;
  /* ⛔⛔ DESFAZER A DUPLA NÃO PODE APAGAR O NÚMERO DE INSCRIÇÃO (24/set/2026).
   * O número de cada pessoa mora em `p1Seq`/`p2Seq` da dupla. Ao virar solo, ele morria
   * junto com a entrada — e o membro MANUAL (sem uid) virava uma STRING, que não carrega
   * campo nenhum: a pessoa ficava sem número e sem o id que a distingue de um homônimo.
   * Cada lado volta com o SEU número, e o manual volta como objeto.
   * [[project_numero_de_inscricao_conta_a_espera]] */
  const _solo = function (uid, nome, seq, manualId) {
    if (uid) {
      const o = { displayName: nome, name: nome, uid: uid, _lateJoin: true };
      if (seq != null) o.enrollSeq = seq;
      return o;
    }
    if (seq == null && !manualId) return nome;   // legado puro: segue string, como era
    const o = { displayName: nome, name: nome, _lateJoin: true };
    if (seq != null) o.enrollSeq = seq;
    if (manualId) o.manualParticipantId = manualId;
    return o;
  };
  const s1 = _solo(e.p1Uid, e.p1Uid ? _dn1 : e.p1Name, e.p1Seq, e.p1ManualId);
  const s2 = _solo(e.p2Uid, e.p2Uid ? _dn2 : e.p2Name, e.p2Seq, e.p2ManualId);
  arr.splice(idx, 1, s1, s2);
  t.updatedAt = new Date().toISOString();
  try { if (typeof win._computeMemberUids === 'function') win._computeMemberUids(t); } catch (e2) {}
  return { ok: true, split: (e.p1Name || '') + ' / ' + (e.p2Name || '') };
}

// ── FECHO de rodada no servidor (Opção B do Suíço-pow2) ─────────────────────────────
// Roda o MESMO fecho que _doCloseRound faz no cliente, mas PURO: re-aplica o placar DEFERIDO
// que fechou a rodada (resultCtx — não persistido no cliente pra evitar o clobber-race) e fecha
// a rodada via a mutação canônica vendorada _applyRoundCloseToTournament (gera a próxima rodada
// classificatória, marca 'phaseComplete' quando há fase seguinte, ou
// 'classificationFinished'/'ligaScheduled'). A ponte 'transition' só atende documentos
// legados ainda não projetados. NÃO faz o commit — quem chama (a CF closeRound) persiste com o boundary.
// Guards de concorrência/idempotência espelham _doCloseRound (só a rodada mais recente e não
// fechada). Ver project_draw_canonization_cf_phase23_deferred / project_concurrency_safe_saves.
function closeRoundCore(t, roundIdx, resultCtx) {
  const win = g.window;
  if (!t) return { ok: false, reason: 'no-tournament' };
  if (t.superEight === true && t.superEightDrawMode === 'single' && t.storageCanonico === true) {
    const plannedRounds = Math.max(1, Math.min(7, Number(t.superEightRounds) || 7));
    const rounds = Array.from({ length: plannedRounds }, (_, index) =>
      (t.matches || []).filter(m => m && Number(m.round) === index + 1 &&
        (m.phaseIndex || 0) === (t.currentPhaseIndex || 0) && !m.isBye && !m.isSitOut));
    if (rounds.some(matches => matches.length !== 2) || roundIdx < 0 || roundIdx >= plannedRounds) {
      return { ok: false, reason: 'incomplete-super-eight-draw' };
    }
    const closed = Array.isArray(t.superEightClosedRounds) ? t.superEightClosedRounds : [];
    if (closed.includes(roundIdx + 1)) return { ok: false, reason: 'already-closed' };
    if (roundIdx > 0 && !closed.includes(roundIdx)) return { ok: false, reason: 'stale-round' };
    if (resultCtx && resultCtx.matchId) {
      if (!rounds[roundIdx].some(m => String(m.id) === String(resultCtx.matchId))) {
        return { ok: false, reason: 'result-outside-round' };
      }
      if (typeof win._applyResultToTournament === 'function') {
        win._applyResultToTournament(t, resultCtx.matchId, resultCtx.payload || {});
      }
    }
    const unfinished = rounds[roundIdx].filter(m => !m.winner);
    if (unfinished.length) return { ok: false, reason: 'round-incomplete', unfinished: unfinished.length };
    t.superEightClosedRounds = closed.concat(roundIdx + 1);
    const hasFollowingPhase = Array.isArray(t.phases) && t.phases.length > (Number(t.currentPhaseIndex) || 0) + 1;
    if (roundIdx === plannedRounds - 1 && !hasFollowingPhase) t.status = 'finished';
    t.updatedAt = new Date().toISOString();
    return { ok: true, branch: roundIdx === plannedRounds - 1
      ? (hasFollowingPhase ? 'phaseComplete' : 'classificationFinished') : 'nextRound' };
  }
  const rounds = Array.isArray(t.rounds) ? t.rounds : [];
  const round = rounds[roundIdx];
  if (!round) return { ok: false, reason: 'no-round' };
  // Re-aplica o placar DEFERIDO do último jogo (o que disparou o auto-close) ANTES de fechar —
  // senão o fresco não tem o vencedor e a rodada parece incompleta.
  if (resultCtx && resultCtx.matchId && typeof win._applyResultToTournament === 'function') {
    win._applyResultToTournament(t, resultCtx.matchId, resultCtx.payload || {});
  }
  // Só fecha a rodada MAIS RECENTE e ainda não fechada — uma chamada stale (echo/retry/corrida)
  // não avança a geração nem transiciona (mesmo guard de _doCloseRound).
  if (roundIdx !== rounds.length - 1) return { ok: false, reason: 'stale-round' };
  if (round.status === 'complete') return { ok: false, reason: 'already-closed' };
  const unfinished = (round.matches || []).filter(function (m) { return !m.winner && !m.isBye && !m.isSitOut; });
  if (unfinished.length > 0) return { ok: false, reason: 'round-incomplete', unfinished: unfinished.length };
  // Decide + executa (a mutação PURA canônica, vendorada e já testada em apply-round-close).
  const branch = win._applyRoundCloseToTournament(t, roundIdx);
  if (branch === 'transition' && typeof win._applySwissEliminationTransition === 'function') {
    win._applySwissEliminationTransition(t, roundIdx);
  }
  return { ok: true, branch: branch };
}

function applyTournamentWO(t, opts) {
  if (!t || typeof g.window._applyWO !== 'function') return { ok: false, outcome: 'error', reason: 'wo-core-unavailable' };
  if (typeof g.window._rehydrateEntryNames === 'function') g.window._rehydrateEntryNames(t);
  return g.window._applyWO(t, opts || {});
}

// Presença que pode destravar substituição de W.O. Usa o mesmo motor vendored da
// tela, mas recebe uma intenção absoluta (presente/retirar) para continuar
// idempotente quando a transação do Firestore for repetida.
function setPresenceWithWOSubstitution(t, opts) {
  const win = g.window;
  if (!t) return { ok: false, reason: 'no-tournament' };
  opts = opts || {};
  const action = opts.action === 'present' ? 'present' : (opts.action === 'clear' ? 'clear' : '');
  if (!action) return { ok: false, reason: 'invalid-action' };
  const who = opts.uid ? { uid: String(opts.uid), displayName: String(opts.name || '') } : opts.manualParticipantId ? { manualParticipantId: String(opts.manualParticipantId), displayName: String(opts.name || '') } : String(opts.name || '');
  if (!who || (typeof who === 'string' && !who)) return { ok: false, reason: 'missing-target' };
  if (!t.checkedIn || typeof t.checkedIn !== 'object') t.checkedIn = {};
  if (!t.absent || typeof t.absent !== 'object') t.absent = {};
  if (!t.checkedInConfirmed || typeof t.checkedInConfirmed !== 'object') t.checkedInConfirmed = {};

  if (action === 'present') {
    win._idMapSet(t, t.checkedIn, who, Number(opts.at) || Date.now());
    win._idMapDel(t, t.absent, who);
    win._idMapDel(t, t.checkedInConfirmed, who);
    const substitutions = typeof win._applyWoSubsToTournament === 'function'
      ? win._applyWoSubsToTournament(t)
      : { ok: false, reason: 'wo-core-unavailable', subCount: 0 };
    return { ok: true, action, substitutions };
  }

  win._idMapDel(t, t.checkedIn, who);
  return { ok: true, action, substitutions: { ok: false, reason: 'not-applicable', subCount: 0 } };
}

function resolveWOSubstitutionChoice(t, absentUid, substituteUid) {
  if (!t || typeof g.window._resolveWoSubChoiceToTournament !== 'function') {
    return { ok: false, reason: 'wo-choice-core-unavailable' };
  }
  if (typeof g.window._rehydrateEntryNames === 'function') g.window._rehydrateEntryNames(t);
  return g.window._resolveWoSubChoiceToTournament(t, String(absentUid || ''), String(substituteUid || ''));
}

function setTournamentWOAbsence(t, identities, wantAbsent) {
  if (!t || typeof g.window._applyAbsenceToggle !== 'function') {
    return { ok: false, reason: 'wo-revert-core-unavailable' };
  }
  const list = Array.isArray(identities) ? identities.filter(Boolean) : [];
  if (!list.length) return { ok: false, reason: 'missing-target' };
  if (typeof g.window._rehydrateEntryNames === 'function') g.window._rehydrateEntryNames(t);
  list.forEach(function (who) { g.window._applyAbsenceToggle(t, who, !!wantAbsent); });
  return { ok: true, action: wantAbsent ? 'absent' : 'revert', targets: list.length };
}

function acceptLigaSubstitution(t, actor, tId, inviteId) {
  const ctx = { tournament: t, actor: actor || {}, changed: false };
  return g.window._spRodaLiga(ctx, function () {
    if (typeof g.window._ligaAcceptSub !== 'function') return { ok: false, reason: 'liga-core-unavailable' };
    g.window._ligaAcceptSub(tId, inviteId);
    return { ok: true, changed: ctx.changed };
  });
}
function runLigaAction(t, actor, action, args) {
  const ctx = { tournament: t, actor: actor || {}, changed: false };
  return g.window._spRodaLiga(ctx, function () {
    const fn = g.window[action];
    if (typeof fn !== 'function') return { ok: false, reason: 'liga-core-unavailable' };
    fn.apply(null, args || []);
    return { ok: true, changed: ctx.changed };
  });
}

/* ⛔⛔ A DECISÃO SOBRE TARDIO EM CHAVE DE FOLGA, COMO FUNÇÃO PURA.
 *
 * Ela vive aqui, e não dentro da callable, por um motivo medido: enquanto morava lá, a única forma
 * de conferi-la era LER o texto do arquivo — e teste que lê texto dá verde com o comportamento
 * quebrado. O revisor pediu exatamente isto: exercitar a decisão de verdade, não procurar palavras.
 * ⇒ a callable vira casca (autenticar, abrir transação, reler, gravar) e TODA a regra está aqui,
 * executável com um torneio na mão.
 *
 * Recebe o torneio JÁ RELIDO dentro da transação e um `integrar` que é o motor. Não lê banco, não
 * grava, não sabe o que é Firestore: devolve o que deve acontecer.
 *   → { ok:true, mudou:false }                   nada a fazer
 *   → { ok:true, mudou:true }                    `t` foi alterado; o chamador grava
 *   → { ok:false, codigo, mensagem }             recusa; o chamador NÃO grava
 */
function decidirTardioNaFolga(t, opts) {
  const o = opts || {};
  const linha = String(o.linha == null ? '' : o.linha);
  const revisao = String(o.revisao || '');
  const acao = String(o.acao || '');
  const agoraIso = String(o.agoraIso || '');
  const integrar = o.integrar;
  const SEM_DESTINO = '_sem_destino';
  const ehSemDestino = (linha === SEM_DESTINO);
  const nao = (codigo, mensagem, extra) => Object.assign({ ok: false, codigo, mensagem }, extra || {});

  if (!['confirmar', 'cancelar'].includes(acao)) return nao('invalid-argument', 'Ação inválida.');
  /* ⛔ a pendência SEM DESTINO nasce sem revisão (não pertence a chave nenhuma): exigir revisão dela
   * a prendia para sempre. Ela aceita só arquivar; confirmar exigiria saber a linha, que é o que falta. */
  if (ehSemDestino && acao !== 'cancelar') {
    return nao('failed-precondition', 'Este pedido ainda não tem chave definida. Só é possível arquivá-lo.');
  }
  if (!revisao && !ehSemDestino) return nao('invalid-argument', 'Revisão da chave obrigatória.');

  const mapa = t && t.tardiosPendentesPorLinha;
  const prop = (mapa && Object.prototype.hasOwnProperty.call(mapa, linha)) ? mapa[linha] : null;
  if (!prop) return { ok: true, mudou: false, motivo: 'sem-pendencia' };
  if (!ehSemDestino && String(prop.revisaoDaChave) !== revisao) {
    return nao('failed-precondition',
      'A chave mudou desde que este pedido foi feito. Abra de novo para decidir sobre a chave atual.');
  }

  if (acao === 'cancelar') { delete mapa[linha]; return { ok: true, mudou: true, acao }; }

  /* ── CONFIRMAR ──────────────────────────────────────────────────────────── */
  const win = (typeof g !== 'undefined' && g.window) ? g.window : (typeof window !== 'undefined' ? window : {});
  const todos = (typeof win._collectAllMatches === 'function')
    ? (win._collectAllMatches(t) || []) : (Array.isArray(t.matches) ? t.matches : []);
  const porId = {};
  todos.forEach((m) => { if (m && m.id != null) porId[String(m.id)] = m; });

  /* ⛔ o retrato é conferido INTEIRO (id, p1, p2). Só "tem placar?" deixava passar uma troca de
   * duplas sem placar, que o redesenho apagaria sem ninguém ver. */
  const mudou = (prop.confrontosAfetados || []).filter((c) => {
    const m = porId[String(c && c.id)];
    if (!m) return true;
    return String(m.p1 == null ? '' : m.p1) !== String((c && c.p1) || '') ||
           String(m.p2 == null ? '' : m.p2) !== String((c && c.p2) || '');
  });
  if (mudou.length) {
    return nao('failed-precondition',
      'A chave mudou desde que este pedido foi feito. Abra de novo para decidir sobre a chave atual.',
      { mudou: mudou.length });
  }
  const sujos = (prop.confrontosAfetados || []).filter((c) => {
    const m = porId[String(c && c.id)];
    return !!(m && (m.winner || m.wo != null || m.resultAt != null || m.startedAt != null ||
      m.liveScored || m.scoreP1 != null || m.scoreP2 != null || m.pendingResult != null ||
      (Array.isArray(m.sets) && m.sets.length)));
  });
  if (sujos.length) {
    return nao('failed-precondition',
      'Há jogo já lançado entre os que mudariam. Refazer a chave apagaria resultado.', { sujos: sujos.length });
  }

  /* ⛔ a identidade é da INSCRIÇÃO inteira: uma pessoa em comum não faz duas duplas serem a mesma */
  const assinaturas = (prop.inscritos || []).map((x) => {
    const ks = (x && Array.isArray(x.chaves) && x.chaves.length)
      ? x.chaves
      : ((x && Array.isArray(x.uids) ? x.uids : []).map((u) => 'uid:' + String(u)));
    return ks.map(String).sort().join('|');
  }).filter(Boolean);
  if (!assinaturas.length) {
    return nao('failed-precondition', 'Este pedido não identifica quem entraria. Peça a inscrição de novo.');
  }

  if (typeof integrar !== 'function') return nao('failed-precondition', 'Motor de chave indisponível.');
  /* ⛔ AO MOTOR VAI O NAMESPACE, NÃO A CHAVE DO MAPA. São coisas diferentes desde que a chave
   * precisou de um rótulo seguro (o Firestore recusa campo de nome vazio, e o namespace da chave
   * única é ''). Mandar a chave faria o motor procurar uma linha chamada "_principal", que não
   * existe, e nada seria aplicado — recusa silenciosa com cara de "ninguém está na espera". */
  const nsDaLinha = String(prop.linha == null ? '' : prop.linha);
  const r = integrar(t, {
    agora: agoraIso, decisaoDoOrganizador: true, linhaDaDecisao: nsDaLinha, assinaturasDaDecisao: assinaturas
  });
  if (!r || !r.ok) return nao('failed-precondition', (r && r.reason) || 'Não foi possível refazer a chave.');

  /* ⛔⛔ A PENDÊNCIA SÓ SAI DEPOIS DE O MOTOR APLICAR, e só se ninguém ficou de fora. Apagar antes e
   * apostar fazia o pedido sumir sem ninguém entrar quando a pessoa já não estava na espera. */
  const aplicadas = Array.isArray(r.assinaturasAplicadas) ? r.assinaturasAplicadas.map(String) : [];
  const faltaram = assinaturas.filter((a) => aplicadas.indexOf(String(a)) < 0);
  if (faltaram.length) {
    const recusa = Array.isArray(r.recusas) && r.recusas.find((item) => item && item.motivo);
    if (recusa) {
      return nao('failed-precondition',
        'A chave não pôde ser refeita com segurança (' + String(recusa.motivo) + '). A pendência foi preservada.',
        { faltaram: faltaram.length, motivo: String(recusa.motivo) });
    }
    return nao('failed-precondition',
      'Quem este pedido nomeia já não está na lista de espera. Confira a inscrição e decida de novo.',
      { faltaram: faltaram.length });
  }
  delete mapa[linha];
  return { ok: true, mudou: true, acao, aplicados: r.placed || 0 };
}

module.exports = { decidirTardioNaFolga, generateLigaRound, applyTournamentWO, setPresenceWithWOSubstitution, resolveWOSubstitutionChoice, setTournamentWOAbsence, acceptLigaSubstitution, runLigaAction, compileFromFmt2, canRecompile, hasDrawnBracket, drawInitial, hasSoleByeAdvancement, repeatedMemberInPair, assignCompetitionTeamsAtInitialDraw, integrateLateEntries, formLatePairCore, splitLatePairCore, closeRoundCore, materializeNextPhase: g.window._phasesEngine && g.window._phasesEngine.materializeNextPhase, standingsDaFaseAnterior: g.window._phasesEngine && g.window._phasesEngine.standingsDaFaseAnterior, phaseComplete: g.window._phasesEngine && g.window._phasesEngine.phaseComplete, groupTeamStandings: g.window._phasesEngine && g.window._phasesEngine.groupTeamStandings, _window: g.window };
