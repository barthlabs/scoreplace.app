// copy-vendor.js — sincroniza a lógica de sorteio do cliente para o Cloud Function.
//
// O autoDraw (server-side) precisa rodar EXATAMENTE a mesma lógica de sorteio
// que o app (cliente) — Rei/Rainha, duplas, equilíbrio, categorias, desempate.
// Em vez de duplicar/portar (que dá drift), copiamos os arquivos-fonte reais
// para ./vendor/ e os carregamos num shim Node (ver draw-core.js).
//
// Roda automaticamente no predeploy (ver firebase.json) — então o que sobe pro
// servidor é SEMPRE a versão atual do cliente. Zero drift.
//
// Uso manual: `node copy-vendor.js`

const fs = require('fs');
const path = require('path');

const SRC_DIR = path.resolve(__dirname, '..', 'js', 'views');
const DOMAIN_DIR = path.resolve(__dirname, '..', 'js', 'domain');
const OUT_DIR = path.resolve(__dirname, 'vendor');

// Ordem não importa pra cópia; o draw-core carrega na ordem certa.
// A cópia de bracket-ui também é carregada pelo shim do autoDraw. Mesmo que o motor
// não abra o placar ao vivo, o domínio precisa acompanhá-la para que nenhum caminho do
// arquivo vendorizado encontre um helper indefinido.
const DOMAIN_FILES = ['phase-advance-options.js', 'tv-result-visibility.js', 'effective-schedule-slot.js', 'regulation-upload-policy.js', 'participant-slot-core.js', 'participant-identity.js', 'waitlist.js', 'standings.js', 'team-competition.js', 'match-timing.js', 'match-day.js', 'monarch-series-group.js', 'monarch-court-series.js', 'court-occupancy.js', 'next-match.js', 'group-alternation.js', 'phase-call-order.js', 'phase-grid-plan.js', 'realtime-freshness.js', 'referee-roster.js', 'round-bounds.js', 'registration-roster.js', 'tournament-billing-core.js'];

const FILES = [
  // ⭐ FASE 2 — o tradutor documento ⇄ subcoleções. Mora aqui (js/views/) porque agora
  // os DOIS lados usam: o gatilho `tournamentMirror` DIVIDE, e o app REMONTA ao abrir um
  // torneio cujos jogos já saíram do documento. Duas cópias divergiriam, e a regra do
  // módulo é `remontar(dividir(t)) === t` — divergir aqui é perder jogo na tela.
  'tournament-split-core.js',
  'tournament-contingency-protocol.js',
  'identity-core.js',
  'persist-core.js',          // _participantUids, _memberUidByName, _idMap*, _entryHasVip (cânone uid)
  'waitlist-core.js',          // _getWaitlist/_removeFromWaitlist/_nameForms/_sanitizeWaitlistVsGroups
  'standings-core.js',         // _standingsCompare — cadeia de desempate padrão (tabela E transição)
  'gender-ratio-core.js',      // proporção de gênero do sorteio equilibrado (o motor chama no servidor)
  'sport-rules.js',            // window.SPORT_RULES — dep de format2 (allowsSingles/teamSize)
  'schedule-poll.js',          // grade estimada canônica, aplicada pelo drawRound no documento fresco
  'team-formation.js',         // máquina pura de convite de dupla; cliente e CF usam a mesma regra
  'tournaments-utils.js',      // _isLigaFormat, _calcNextDrawDate
  // _countCompetitors/_waitlistPeopleCount — as contagens que o CARTÃO mostra. O
  // resumo (tournamentSummary) TEM que usar estas, não uma cópia: medido em
  // 25/ago/2026, uma reimplementação divergia em 10 dos 28 torneios da base real.
  // Tem DOM, mas só dentro de funções que o servidor nunca chama (mesma regra do
  // tournaments-draw.js; conferido no load).
  'tournaments.js',
  'tournaments-categories.js', // _displayCategoryName, _sortCategoriesBySkillOrder, _getParticipantCategories, _participantInCategory
  'format2.js',                // FORMAT2.normalize/compileToPhases — CONFIGURADOR canônico (fmt2 → phases)
  'tournament-titles.js',      // títulos derivados da configuração e da última fase decidida
  'super-eight-core.js',       // oito atletas, sete rodadas, parcerias únicas
  'bracket-model.js',          // _appendCanonicalColumn
  'bracket-logic.js',          // _computeStandings, _generateNextRound, geradores Rei/Rainha + padrão + round-robin
  'bracket-policy.js',         // contrato puro: políticas fechadas de chave e sobra única
  'chaves.js',                 // window._chaves — desenho determinístico da chave: f(N, formato). Sem estado.
  'chaves-adapter.js',         // window._chavesAdapter — desenho → matches do app, com id ESTRUTURAL (p0-VC-R1-P3)
  'bracket-ui.js',             // _applyResultToTournament (fecho de rodada re-aplica o placar deferido) — DOM só em funções que o servidor não chama
  'phases-engine.js',          // _phasesEngine.generatePhase — motor multi-fase (lógica pura)
  // _buildPhase0Cfg/_buildPhase0Pool/_formDoublesTeams/_buildDoubleElimBracket/
  // _buildRepechageDoubleElim/_applyMixedOriginCategories — os helpers do SORTEIO INICIAL.
  // O arquivo tem DOM (painéis/diálogos), mas só dentro de funções que o servidor NUNCA
  // chama — no load ele é limpo (mesma regra do _fireLigaAutoDraw, ver README).
  'tournaments-draw.js',
  // checkPowerOf2/checkOddEntries/_diagnoseAll/_soloMoveOut — o diagnóstico e os núcleos
  // de elenco que a resolução usa. Mesmo caso do tournaments-draw.js: tem DOM (painéis),
  // mas só DENTRO de funções que o servidor nunca chama; no load é limpo (verificado).
  'tournaments-draw-prep.js',
  // _applyDrawDecisions + núcleos PUROS extraídos dos handlers de painel (resto/pow2/
  // ímpar/chamada). É o que faz o servidor aplicar a decisão do organizador ao elenco
  // com a MESMA função do cliente. Ver docs/sorteio-ciclo-decisoes.md.
  'draw-decisions.js',
  'wo-log.js',               // registro append-only de W.O. compartilhado com a substituição
  'liga-substitution.js',    // núcleo de substituição executado no contexto isolado da CF
  // Motor de W.O. puro: a tela só envia intenção; a CF roda este mesmo arquivo.
  'wo-core.js',
];

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

let copied = 0;
for (const f of FILES) {
  const src = path.join(SRC_DIR, f);
  const dst = path.join(OUT_DIR, f);
  if (!fs.existsSync(src)) {
    console.error(`[copy-vendor] FONTE AUSENTE: ${src}`);
    process.exit(1);
  }
  fs.copyFileSync(src, dst);
  copied++;
  console.log(`[copy-vendor] ${f} (${fs.statSync(dst).size} bytes)`);
}
console.log(`[copy-vendor] ✓ ${copied} arquivos sincronizados em vendor/`);

for (const f of DOMAIN_FILES) {
  const src = path.join(DOMAIN_DIR, f);
  const dst = path.join(OUT_DIR, f);
  if (!fs.existsSync(src)) { console.error(`[copy-vendor] DOMÍNIO AUSENTE: ${src}`); process.exit(1); }
  fs.copyFileSync(src, dst);
  console.log(`[copy-vendor] ${f} (domínio TypeScript gerado)`);
}

/* ── O TRADUTOR TAMBÉM VAI PRO functions/ (2.0.120) ───────────────────────────
 * ⛔ MEDIDO: `functions/index.js` tinha ZERO menção à divisão (`grep -c` = 0). O
 * `enrollParticipant` mora lá e fazia `tx.get(docRef)` → `computeEnroll(snap.data(), …)`.
 * Num torneio DIVIDIDO o campo `participants` do documento é `[]`, então ele conferia
 * lotação e duplicata contra uma lista VAZIA e gravava o novo inscrito num campo que a
 * leitura (`montarDoBanco`) sobrescreve com a subcoleção. A pessoa sumia.
 * Não chegou a acontecer: medido no Confra, 148 uids no doc = 148 docs em `inscritos` e
 * `participants: []` — ninguém se inscreveu depois da divisão.
 * ⭐ A regra da chave do inscrito (`chaveDoInscrito`) NÃO pode ser reescrita lá: duas
 * cópias divergem, e divergir numa chave é gravar o registro de A por cima do de B.
 * Por isso o arquivo viaja — mesma fonte, dois destinos. */
const OUT_FN = path.resolve(__dirname, '..', 'functions', 'vendor');
// Só o tradutor de torneio precisa viajar ao codebase principal. A antiga cópia de
// `amizade-core.js` foi removida quando a autoridade de amizade foi consolidada no
// servidor; mantê-la nesta lista fazia todo deploy do autoDraw abortar por fonte ausente.
const SO_FUNCTIONS = ['tournament-split-core.js'];
const DOMAIN_TO_FUNCTIONS = ['tv-result-visibility.js', 'regulation-upload-policy.js', 'participant-slot-core.js', 'participant-identity.js', 'waitlist.js', 'referee-roster.js', 'registration-roster.js', 'tournament-billing-core.js'];
if (!fs.existsSync(OUT_FN)) fs.mkdirSync(OUT_FN, { recursive: true });
for (const f of SO_FUNCTIONS) {
  fs.copyFileSync(path.join(SRC_DIR, f), path.join(OUT_FN, f));
  console.log(`[copy-vendor] functions/vendor/${f}`);
}
for (const f of DOMAIN_TO_FUNCTIONS) {
  fs.copyFileSync(path.join(DOMAIN_DIR, f), path.join(OUT_FN, f));
  console.log(`[copy-vendor] functions/vendor/${f} (domínio TypeScript gerado)`);
}
// A configuração visual da TV usa um esquema único no browser e nas duas portas.
const TV_LAYOUT_SOURCE = path.resolve(__dirname, '..', 'js', 'tv-layout-core.js');
for (const dest of [path.join(__dirname, 'tv-layout-core.js'), path.join(OUT_FN, 'tv-layout-core.js')]) {
  fs.copyFileSync(TV_LAYOUT_SOURCE, dest);
  console.log(`[copy-vendor] ${path.relative(path.resolve(__dirname, '..'), dest)} (layout da TV)`);
}
const TV_DENSITY_SOURCE = path.resolve(__dirname, '..', 'js', 'tv-content-density-core.js');
fs.copyFileSync(TV_DENSITY_SOURCE, path.join(__dirname, 'tv-content-density-core.js'));
console.log('[copy-vendor] functions-autodraw/tv-content-density-core.js (densidade da TV)');

/* ── E O CONSTRUTOR DO SUBDOC DE RESULTADO VIAJA NA MÃO CONTRÁRIA (2.1.30) ────
 * `functions/match-roster.js` é quem sabe montar `tournaments/{id}/results/{matchId}`,
 * inclusive o cuidado de CARREGAR O `replay` ADIANTE — coisa que o servidor não sabe
 * recalcular e que um `set` sem merge apagaria pra sempre.
 * Agora o autoDraw também grava esse subdoc (a CF assumiu o espelho que era do
 * cliente), e reescrever o construtor lá seria a SEGUNDA cópia de um mesmo formato —
 * que é exatamente o que produziu o estrago do grupo V, com duas cópias do mesmo jogo
 * discordando. Mesma fonte, dois destinos; o gate de vendor acusa se divergirem.
 * ⚠️ A fonte aqui é `functions/`, não `js/views/` — por isso o laço tem SRC próprio. */
/* ⭐ E O RECONCILIADOR DA MARCA DA CATEGORIA viaja na mesma mão (2.3.91): a porta
 * `applyEnrollmentAssignments` grava `skillBySport` no perfil, e a marca
 * `skillBySportSource` tem de ser apagada pela MESMA regra que as portas do outro
 * codebase usam. Duas cópias da regra divergiriam em silêncio — o gate de vendor compara
 * byte a byte justamente para isso. */
const DE_FUNCTIONS = ['match-roster.js', 'phase-index-certificate-core.js',
  'result-visibility-roster-core.js', 'result-visibility-fence-core.js'];
for (const f of DE_FUNCTIONS) {
  const src = path.resolve(__dirname, '..', 'functions', f);
  if (!fs.existsSync(src)) { console.error(`[copy-vendor] FONTE AUSENTE: ${src}`); process.exit(1); }
  fs.copyFileSync(src, path.join(OUT_DIR, f));
  console.log(`[copy-vendor] vendor/${f} (de functions/)`);
}

/* A projeção lossless das fases é usada tanto pelo backfill administrativo
 * quanto pelo autoDraw. O artefato do autoDraw é implantado isoladamente:
 * exigir `../functions/...` dele funciona no checkout, mas quebra o container
 * publicado porque esse diretório não existe dentro do source bundle. */
const CORE_TO_AUTODRAW = [
  'legacy-phase-projection-core.js',
  'legacy-category-definition-core.js',
  'category-eligibility-core.js',
  'category-removal-core.js',
  'registration-category-bridge-core.js',
  'billing-terms-core.js',
  'manual-name-key-core.js'
];
for (const f of CORE_TO_AUTODRAW) {
  const src = path.resolve(__dirname, '..', 'functions', f);
  if (!fs.existsSync(src)) { console.error(`[copy-vendor] FONTE AUSENTE: ${src}`); process.exit(1); }
  fs.copyFileSync(src, path.join(OUT_DIR, f));
  console.log(`[copy-vendor] vendor/${f} (core compartilhado de functions/)`);
}

// Núcleos dos grupos oficiais: a mesma fonte viaja às duas codebases.
const CORE_OFICIAL_FROM_FUNCTIONS = ['official-groups-core.js', 'has-drawn-bracket.js'];
for (const f of CORE_OFICIAL_FROM_FUNCTIONS) {
  const src = path.resolve(__dirname, '..', 'functions', f);
  if (!fs.existsSync(src)) { console.error(`[copy-vendor] FONTE AUSENTE: ${src}`); process.exit(1); }
  for (const out of [OUT_DIR, OUT_FN]) {
    fs.copyFileSync(src, path.join(out, f));
    console.log(`[copy-vendor] ${path.relative(path.resolve(__dirname, '..'), out)}/${f}`);
  }
}

// A chave do controle regional usa exatamente a mesma regra de fuso nas duas codebases.
const OPERATION_DAY_FILES = ['agenda-core.js', 'operation-day.js'];
for (const f of OPERATION_DAY_FILES) {
  const src = path.join(__dirname, f);
  for (const out of [OUT_DIR, OUT_FN]) {
    fs.copyFileSync(src, path.join(out, f));
    console.log(`[copy-vendor] ${path.relative(path.resolve(__dirname, '..'), out)}/${f}`);
  }
}
