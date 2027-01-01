'use strict';
const { createHash } = require('crypto');
const tvResultVisibility = require('./vendor/tv-result-visibility');
const Split = require('./vendor/tournament-split-core.js');
const LegacyCategories = require('./vendor/legacy-category-definition-core.js');
const { DEFAULT_SERVICE_FEE_CENTS } = require('./tournament-fee-simulator.js');
const WINDOW_MS = 24 * 60 * 60 * 1000;
const SUPER8_TEMPLATE_IDS = new Set(['super8_individual', 'super8_doubles', 'super8_individual_elimination', 'super8_doubles_elimination']);
const INTERNAL = new Set(['__proto__', 'prototype', 'constructor', 'matches', 'rounds', 'participants', 'creationTemplate',
  'standbyParticipants', 'waitlist', 'memberUids', 'adminUids', 'coHosts', 'creatorUid', 'organizerUid',
  'isSandbox', '_semPesados', 'pendingDraw', 'results', 'history', 'winner', 'playerUids']);
['billingContract', 'billingQuote', 'billingSettlement', 'billingTermsAcceptance'].forEach(key => INTERNAL.add(key));
// `history` é reservado no documento do torneio, mas `rigorRequire.history` é uma
// escolha booleana declarativa do formulário: exigir ou não histórico do atleta ao se
// inscrever. A exceção é pelo CAMINHO completo, nunca pelo nome solto; assim não abre
// `history` em nenhum outro objeto enviado pelo cliente. [[regression_rigor_history_is_config]]
const DECLARATIVE_RESERVED_PATHS = new Set(['rigorRequire.history']);
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.keys(value).sort().reduce((out, key) => {
    out[key] = canonical(value[key]); return out;
  }, {});
  return value;
}
function checkNested(value, fail, path) {
  if (!value || typeof value !== 'object') return;
  Object.keys(value).forEach(key => {
    const at = (path ? path + '.' : '') + key;
    // O caminho não contém valor do formulário; ele identifica apenas o nome estrutural
    // que a fronteira recusou. Sem isso, "Estado de execução" repetia a mesma mensagem
    // para causas diferentes e tornava impossível corrigir a origem verificavelmente.
    const roundsRule = /^fmt2[.](rotationCategoryRules|eliminatoria[.]formationCategoryRules)[.]\d+[.]rounds$/.test(at) &&
      Number.isInteger(value[key]) && value[key] >= 1 && value[key] <= 128;
    if ((INTERNAL.has(key) && !DECLARATIVE_RESERVED_PATHS.has(at) && !roundsRule) || (key.startsWith('_') && !['_intervalAuto', '_scoreBy'].includes(key))) fail('invalid-argument', 'Estado de execução não pertence à configuração: ' + at + '.');
    checkNested(value[key], fail, at);
  });
}
// O cliente já remove marcadores de execução antes da chamada, mas a fronteira do
// servidor é a última garantia: versões em cache, templates antigos e campos que uma
// tela anexa depois da montagem não podem impedir a criação de um torneio. Eles não são
// aceitos nem persistidos — são simplesmente descartados ANTES da validação. Os nomes
// reservados sem `_` (participants, matches, history etc.) continuam sendo recusados.
// [[regression_create_runtime_markers_are_never_saved]]
function withoutRuntimeState(value) {
  if (Array.isArray(value)) return value.map(withoutRuntimeState);
  if (!value || typeof value !== 'object') return value;
  return Object.keys(value).reduce((out, key) => {
    // `__proto__` parece marcador por começar com `_`, mas é injeção de protótipo,
    // não estado da tela: precisa chegar a `checkNested` para ser recusado.
    if (!key.startsWith('_') || key === '__proto__') out[key] = withoutRuntimeState(value[key]);
    return out;
  }, {});
}
// Dependências injetadas: este é o handler real, também executado pelos testes.
function makeCreateTournament({ db, HttpsError, FieldValue, fields, cloneConfig, validateCapacity, validatePolicy, validateIntent, validateTvLayout, isAdmin, artBucket, compile, boundary, readTournament, summaryCore, summaryHelpers, super8TemplatesEnabled = true, paidSuper8TemplatesEnabled = false, now = Date.now }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  return async function createTournament(request) {
    const uid = request.auth && request.auth.uid;
    if (!uid) fail('unauthenticated', 'Entre na sua conta para criar um torneio.');
    const input = request.data || {}, id = input.tournamentId;
    const templatePresetId = input.templatePresetId;
    if (templatePresetId !== undefined) {
      if (typeof templatePresetId !== 'string' || !SUPER8_TEMPLATE_IDS.has(templatePresetId)) fail('invalid-argument', 'Modelo de torneio desconhecido.');
      if (!super8TemplatesEnabled) fail('failed-precondition', 'Os modelos Super 8 ainda não estão disponíveis. Atualize o aplicativo e tente novamente.');
      if (templatePresetId.endsWith('_elimination') && !paidSuper8TemplatesEnabled) fail('failed-precondition', 'Este modelo exige a cobrança do torneio, ainda indisponível.');
    }
    const match = typeof id === 'string' && /^tour_(\d{13})_([a-f0-9]{32})$/.exec(id);
    const clock = now(), iso = new Date(clock).toISOString();
    // O instante faz parte do ID: renovar a validade exige UMA NOVA intenção/ID.
    // Recibo expirado/removido nunca permite ressuscitar o ID antigo.
    if (!match || Number(match[1]) > clock + 60000 || clock - Number(match[1]) > WINDOW_MS) {
      fail('invalid-argument', 'Pedido de criação inválido ou expirado. Abra uma nova criação.');
    }
    const incoming = input.config;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) fail('invalid-argument', 'Configuração inválida.');
    const raw = withoutRuntimeState(incoming);
    delete raw.regulationUploadPolicy;
    checkNested(raw, fail);
    const config = {};
    Object.keys(raw).forEach(key => {
      if (!fields.has(key) || key === 'phases' || key === 'ligaRRSchedule' || key === 'testModeEnabled') fail('invalid-argument', 'Campo de criação não permitido: ' + key);
      try { config[key] = key === 'tvLayout' && validateTvLayout ? validateTvLayout(raw[key]) :
        key === 'tvRotation' ? require('./tv-layout-core').normalizeRotation(raw[key], id, null, artBucket && artBucket()) :
        key === 'tvScreens' ? require('./tv-layout-core').normalizeScreens(raw[key]) : cloneConfig(raw[key], 0, [key]); }
      catch (error) { fail('invalid-argument', error.message); }
    });
    checkNested(config, fail);
    try { config.tvResultVisibility = tvResultVisibility.normalize(
      Object.hasOwn(config, 'tvResultVisibility') ? config.tvResultVisibility : tvResultVisibility.empty()); }
    catch (error) { fail('invalid-argument', error.message); }
    if ('dateCardColors' in config) {
      try { require('./date-card-colors-core').validate(config.dateCardColors); }
      catch (error) { fail('invalid-argument', error.message); }
    }
    if ('coverGradientBlend' in config && config.coverGradientBlend !== null &&
        (typeof config.coverGradientBlend !== 'number' || !Number.isFinite(config.coverGradientBlend) || config.coverGradientBlend < 0 || config.coverGradientBlend > 100)) {
      fail('invalid-argument', 'Largura da mistura inválida.');
    }
    if(config.scheduleWindow) delete config.scheduleWindow.groupAlternation;
    require('./category-window-core').validate(config, HttpsError);
    if ((config.phases || []).some(phase=>phase && phase.thirdPlacePolicy !== undefined))
      require('./fast8-configuration-core').validateIntent(Object.assign({},config,{scheduleWindow:{groupAlternation:false}}),HttpsError);
    if ('membersOnly' in config || 'organizerOnly' in config) {
      if (typeof config.isPublic !== 'boolean' || typeof config.membersOnly !== 'boolean' || typeof config.organizerOnly !== 'boolean'
        || [config.isPublic, config.membersOnly, config.organizerOnly].filter(Boolean).length > 1) {
        fail('invalid-argument', 'Selecione uma única visibilidade para o torneio.');
      }
    }
    if (validatePolicy) validatePolicy(config, HttpsError);
    if (config.registrationSettings !== undefined) {
      try { config.registrationSettings = require('./registration-settings-core').validate(config.registrationSettings, config.combinedCategories); }
      catch (error) { fail('invalid-argument', error.message); }
    }
    if (config.fmt2 && validateIntent) validateIntent(config.fmt2, HttpsError, undefined, undefined, config.combinedCategories,
      category => require('./vendor/super-eight-core').categoryPopulation(config, category));
    if (config.scheduleWindow?.interleavedPlan?.schema===2) {
      try { const w=require('./draw-core')._window; w.ScoreplacePhaseGridPlan.assertPlan(config,config.scheduleWindow.interleavedPlan,config.scheduleWindow.days,w); }
      catch(error) {fail('invalid-argument',error.message);}
    }
    if (Object.hasOwn(config, 'groupFormation')) {
      validateIntent({groupFormation:config.groupFormation}, HttpsError);
      if (!config.fmt2) fail('invalid-argument', 'A formação dos grupos exige a configuração de formato.');
      const context = {sport:config.sport, categories:config.combinedCategories || []};
      const mirror = compile({groupFormation:config.groupFormation}, context).cfg.groupFormation;
      const effective = compile(config.fmt2, context).cfg.groupFormation;
      if (JSON.stringify(canonical(mirror)) !== JSON.stringify(canonical(effective))) {
        fail('invalid-argument', 'Formação dos grupos divergente entre formato e torneio.');
      }
      config.groupFormation = mirror;
    }
    if (config.lateEnrollment === 'closed' && config.newMatchups === true) {
      fail('invalid-argument', 'Novos confrontos exigem inscrições abertas.');
    }
    const tieCore = require('./phase-tie-core');
    try { tieCore.validateRankingCriteria(config); }
    catch (error) { fail('invalid-argument', error.message); }
    tieCore.canonicalizeTieFallback(config);
    if (validateCapacity) validateCapacity(config);
    const hasFmt2 = !!(config.fmt2 && typeof config.fmt2 === 'object' && !Array.isArray(config.fmt2));
    if (typeof config.name !== 'string' || !config.name.trim() || config.name.length > 240 ||
        typeof config.sport !== 'string' || !config.sport.trim() || config.sport.length > 120 ||
        (!hasFmt2 && (typeof config.format !== 'string' || !config.format.trim()))) fail('invalid-argument', 'Informe nome, modalidade e formato.');
    const { tvRotation, ...baseConfig } = config;
    if (Buffer.byteLength(JSON.stringify(baseConfig)) > 96 * 1024) fail('invalid-argument', 'Configuração grande demais.');
    const sourceId = input.tvRotationSourceId;
    if (sourceId !== undefined && (typeof sourceId !== 'string' || !/^[A-Za-z0-9_-]{1,240}$/.test(sourceId) ||
        sourceId.startsWith('sb_') || tvRotation !== undefined)) fail('invalid-argument', 'Origem das telas inválida.');
    // Preservar o hash histórico de criações comuns: recibos já gravados antes
    // desta versão precisam continuar aceitando o retry do mesmo pedido/ID.
    // Campos novos só entram no envelope quando mudam de fato a intenção.
    const intent = templatePresetId
      ? { config, ...(sourceId ? { tvRotationSourceId:sourceId } : {}), templatePresetId }
      : (sourceId ? { config, tvRotationSourceId:sourceId } : config);
    const hash = createHash('sha256').update(JSON.stringify(canonical(intent))).digest('hex');
    const ref = db.collection('tournaments').doc(id);
    const summaryRef = db.collection('tournaments_summary').doc(id);
    const receipt = db.collection('tournamentCreationRequests').doc(id);
    return db.runTransaction(async tx => {
      const prior = await tx.get(receipt);
      const snap = await tx.get(ref);
      if (prior.exists) {
        const accepted = prior.data();
        if (accepted.uid !== uid || accepted.hash !== hash) fail('already-exists', 'Este pedido já foi usado para outra criação.');
        if (!snap.exists) fail('not-found', 'Este torneio já foi apagado.');
        const summary = await tx.get(summaryRef);
        if (!summary.exists) console.warn('[createTournament] resumo ausente em retry de criação; nenhuma escrita feita', id);
        const tournament = await readTournament(tx, ref, id);
        return { ok: true, changed: false, tournament };
      }
      if (snap.exists) fail('already-exists', 'Este identificador já pertence a outro torneio.');
      const { readOrganizerLocks, assertOrganizerCanOperate } = require('./offline-organizer-locks');
      assertOrganizerCanOperate(await readOrganizerLocks(tx, db, [uid]), null, HttpsError);
      const t = Object.assign({}, config);
      if (templatePresetId) t.creationTemplate = { id: templatePresetId, version: 1 };
      if (sourceId) {
        const source = await tx.get(db.collection('tournaments').doc(sourceId));
        if (!source.exists || !isAdmin(source.data(), uid)) fail('permission-denied', 'Só a organização pode copiar telas de patrocinadores.');
        const stored = source.data().tvRotation;
        if (stored) {
          try {
            const groupCopy = stored.placement === 'group'
              ? { ...stored, slides:stored.slides.map(slide=>({ ...slide, assets:[] })) } : stored;
            t.tvRotation = require('./tv-layout-core').normalizeRotation(groupCopy,
              stored.placement === 'group' ? id : sourceId, stored.placement === 'group' ? null : stored, artBucket && artBucket());
          }
          catch (error) { fail('failed-precondition', error.message); }
        }
      }
      if (config.fmt2) {
        const out = compile(config.fmt2, { sport: t.sport, categories: config.combinedCategories || [], population:category=>require('./vendor/super-eight-core').categoryPopulation(t,category), resultEntry: t.resultEntry || ['organizer'], lateEnrollment: t.lateEnrollment, newMatchups: t.newMatchups });
        Object.assign(t, out.topLevel);
        t.phases = out.phases; t.fmt2 = out.cfg;
        if(t.fmt2.eliminatoria) delete t.fmt2.eliminatoria.groupCrossChangeConfirmed;
        // Só torneios criados depois deste contrato recebem títulos derivados
        // no encerramento. Documentos históricos não são migrados nem regravados.
        t.rulesContractVersion = 2;
        if (Array.isArray(config.roundBounds) && t.phases[0]) t.phases[0].roundBounds = config.roundBounds;
        const lastBounds = config.fmt2.eliminatoria && config.fmt2.eliminatoria.roundBounds;
        if (Array.isArray(lastBounds) && t.phases.length > 1) t.phases[t.phases.length - 1].roundBounds = lastBounds;
      }
      require('./fast8-configuration-core').validateIntent(t,HttpsError);
      // Torneio sem categorias nasce realmente vazio. A projeção histórica só
      // é usada quando há rótulos declarados; sem eles ela inventaria "Geral".
      let categoryDefinitions;
      try {
        const labels = LegacyCategories.legacyLabels(t, []);
        categoryDefinitions = labels.length ? LegacyCategories.projectedDefinitions(t, []).definitions : [];
      } catch (error) { fail('invalid-argument', error.message); }
      t.categoryDefinitions = categoryDefinitions;
/* O organizador é exclusivamente o `creatorUid`. Nome, foto e contato vivem no
       * perfil e a tela os hidrata pelo UID; congelar displayName aqui faria o
       * torneio envelhecer quando a pessoa atualizasse o próprio perfil. */
      const registration = config.registrationSettings;
      const pricing = registration && registration.pricing;
      const requiresCheckout = pricing && (pricing.mode === 'single'
        ? pricing.cents > 0
        : Object.keys(pricing.centsByCategory || {}).some(category => pricing.centsByCategory[category] > 0))
        || registration && registration.passServiceFeeToParticipant === true;
      Object.assign(t, { id, name: config.name.trim(), status: registration && (registration.source === 'external' || requiresCheckout) ? 'closed' : 'open', storageCanonico: true,
        creatorUid: uid, organizerUid: uid, organizerId: uid,
        coHosts: [],
        // O elenco também nasce canônico e vazio. Sem este recibo, a primeira
        // inscrição cai no escritor legado de participants mesmo em torneio novo.
        canonicalRegistrationMigration: {
          fingerprint: 'native:' + id, registrationCount: 0,
          source: 'native', appliedBy: uid
        },
        memberUids: [uid],
        participants: [], standbyParticipants: [], matches: [], rounds: [], groups: [],
        currentPhaseIndex: 0, createdAt: iso, updatedAt: iso,
        history: [{ date: iso, message: 'Torneio Criado' }] });
      // Só novos torneios recebem o contrato. Torneios legados, CULT, Confra e
      // Neon não são migrados nem cobrados retroativamente.
      t.billingContract = { schema: 1, currency: 'BRL', feeCentsPerPerson: DEFAULT_SERVICE_FEE_CENTS,
        createdAt: iso, quoteId: '' };
      const result = boundary(t);
      /* ⛔⛔⛔ O TORNEIO NASCE DIVIDIDO. Ordem do dono, 27/set/2026: _"nao é pra dividir em voo. é
       * pra nascer dividido"_.
       *
       * POR QUÊ, e é a raiz de uma classe inteira de defeito: dividindo em voo existem DUAS formas
       * do mesmo torneio — inteira e dividida — e a troca acontece num momento imprevisível, quando
       * ele cruza o tamanho. Todo leitor, escritor e conferidor tem de acertar as DUAS, e quem só
       * acerta uma falha em SILÊNCIO: a forma que ele não conhece simplesmente não tem o campo que
       * ele procura. Nascendo dividido a forma é UMA SÓ desde o primeiro dia.
       *
       * ⭐ E NÃO É TERRENO NOVO — é o terreno onde a maioria já está. Medido em 27/set: dos 78
       * torneios, 41 já estão divididos, e 40 deles com EXATAMENTE este conjunto de partes. O que
       * muda aqui é a hora em que isso passa a valer, não o formato.
       *
       * ⛔ A FORMA TEM DE SER IDÊNTICA À QUE O SEPARADOR PRODUZ, senão nasce um terceiro estado —
       * que seria o oposto do que esta mudança existe para resolver. São três coisas, e conferidas
       * por teste contra o separador real:
       *   ① os campos ficam como ARRAY VAZIO no documento (é o que `dividir` deixa, não `delete`);
       *   ② `_semPesados` diz quais partes moram fora;
       *   ③ `_nPartes` diz QUANTAS moram fora — e zero significa "vazio de verdade, não busque".
       *      Sem o contador, o leitor cai na heurística e pode sair procurando parte que não existe.
       * `_nJogos`/`_nGrupos` continuam por compatibilidade: app já instalado ainda lê esses.
       *
       * ⚠️ `grupos` FICA DE FORA de propósito: só 1 torneio em produção o tem separado, contra 40
       * com os outros três. Sair daqui com ele seria estrear um conjunto que ninguém rodou.
       * [[project_torneio_nasce_dividido]] */
      /* ⛔ Não repetir a lista aqui. Criação, abertura, escrita e autoDraw precisam nascer
       * do mesmo contrato: uma parte canônica nova tem de passar a existir para todo leitor
       * e escritor no mesmo commit, sem alguém lembrar deste arquivo. `_semPesados` recebe a
       * cópia só para a nativa instalada; a decisão de negócio segue `Split.PARTES_CANONICAS`.
       * [[project_torneio_nasce_dividido]] */
      const PARTES_AO_NASCER = Split.PARTES_CANONICAS.slice();
      const _nascendoDividido = {
        _semPesados: PARTES_AO_NASCER,
        _nPartes: PARTES_AO_NASCER.reduce((acc, nome) => { acc[nome] = 0; return acc; }, {}),
        _nJogos: 0, _nGrupos: 0
      };
      PARTES_AO_NASCER.forEach((nome) => { result.persist[nome] = []; });
      const persistido = Object.assign({}, result.persist, _nascendoDividido, {
          // Prova de origem, não um novo seletor de formato. Torneios criados
          // por esta porta nunca tiveram documento inteiro para ser migrado, logo
          // não podem nem devem receber um "backup pré-divisão" inventado depois.
          // A leitura segue sendo sempre pelas partes canônicas.
          splitProvenance: { kind: 'born-canonical', schema: 1, writer: 'createTournament' },
          _nascidoEm: FieldValue.serverTimestamp()
      });
      let resumoInicial;
      try {
        if (!summaryCore || typeof summaryCore.buildSummary !== 'function' || typeof summaryHelpers !== 'function') {
          throw new Error('builder/helpers oficiais do resumo indisponíveis');
        }
        const helpers = summaryCore.helpersComInscricoes(persistido, summaryHelpers(), []);
        const rosterVazio = Object.assign({}, persistido, {
          participants: [], waitlist: [], standbyParticipants: [], placeholderReservations: [], monarchWaitlist: {}
        });
        resumoInicial = summaryCore.buildSummary(persistido, id, helpers, rosterVazio);
        if (!resumoInicial) throw new Error('builder não produziu resumo');
        resumoInicial.sourceVersionMicros = clock * 1000;
      } catch (error) {
        console.error('[createTournament] não foi possível preparar resumo inicial', id, error && error.message);
        fail('internal', 'Não foi possível preparar o resumo inicial do torneio.');
      }
      // Raiz, recibo e índice leve nascem no mesmo commit: nunca há um torneio
      // novo elegível que a lista summary-first ainda não consiga encontrar.
      tx.create(ref, persistido);
      tx.create(receipt, { uid, hash, expiresAt: Number(match[1]) + WINDOW_MS + 60000 });
      tx.create(summaryRef, resumoInicial);
      return { ok: true, changed: true, tournament: result.clean };
    });
  };
}
module.exports = { makeCreateTournament, WINDOW_MS, SUPER8_TEMPLATE_IDS };
