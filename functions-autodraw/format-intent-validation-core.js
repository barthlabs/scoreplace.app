'use strict';

// Valida a intenção declarada na criação e na edição sem sorteio. O projetor
// de torneios históricos continua aceitando seus dialetos antigos; não validar
// documentos já salvos durante leitura, sorteio ou lançamento de resultado.
const ENUMS = [
  ['classificationSliderMode',['common','category']],
  ['eliminatoria.formationSliderMode',['common','category']],
  ['disputa', ['individual', 'dupla']],
  ['parceria', ['fixa', 'rei_rainha', 'sorteio_rodada', 'super_eight', 'rotation_groups_8', 'rotation_groups']],
  ['superEightDrawMode', ['single', 'rounds']],
  ['formacaoDupla', ['manual', 'sorteio']],
  ['manualPairingPolicy', ['organizer_only', 'athletes_only', 'open']],
  ['classifScope', ['overall', 'per_group']],
  ['tieResolution', ['draw_order', 'singles_then_draw', 'singles_draw_two', 'referee_draw']],
  ['tieSinglesMargin', [1, 2]],
  ['rodadas.modo', ['todos', 'fixo']],
  ['rodadas.turnos', ['ida', 'ida_volta']],
  ['classificationPairing.strategy', ['ranking_clusters', 'free_draw']],
  ['classificationPairing.rematchPolicy', ['exhaust_cluster_before_repeat']],
  ['rankingRemainderPolicy', ['lottery_average', 'waitlist_legacy']],
  ['rankingSitOutScoring.mode', ['average', 'zero', 'fixed']],
  ['classificationSchedule.mode', ['free', 'structured']],
  ['groupFormation.mode', ['count', 'size']],
  ['eliminatoria.formacao', ['performance', 'equilibrio', 'sorteio']],
  ['eliminatoria.semeadura', ['performance', 'equilibrio', 'sorteio', 'grupos']],
  ['eliminatoria.lateEnrollment', ['inherit', 'closed', 'standby', 'expand']],
  ['eliminatoria.newMatchups', ['inherit', true, false]],
  ['eliminatoria.lineAssignment', ['strategy', 'rank_ranges']],
  ['eliminatoria.bestNextByGroup.metric', ['points_per_game', 'win_rate', 'total_points']],
  ['eliminatoria.grandFinalReset', [true, false]]
];
const INTEGERS = [
  ['grupos', 1],
  ['eliminatoria.linhas', 1],
  ['eliminatoria.finalSeriesBestOf', 1],
  ['eliminatoria.bestNextByGroup.count', 0],
  ['eliminatoria.bestNextByGroup.destIndex', 0],
  ['classificados', 1],
  ['tieSinglesPoints', 1],
  ['rankingScoringCount', 1],
  ['rodadas.n', 1],
  ['classificationPairing.clusterSize', 2],
  ['classificationSchedule.gamesPerUnit', 1],
  ['groupFormation.value', 1]
];

function explicitValue(object, path) {
  const parts = path.split('.');
  let current = object;
  for (const part of parts) {
    if (!current || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, part)) {
      return { present: false };
    }
    current = current[part];
  }
  return { present: true, value: current };
}

function rotationTableRecompileNeeded(storedFmt2, patchFmt2) {
  return patchFmt2 !== undefined && (patchFmt2?.rotationTable ?? null) !== (storedFmt2?.rotationTable ?? null);
}

function validateHistoricalSinglesIdentity(stored, requestedTeamSize, HttpsError) {
  if (!stored || !stored.fmt2 || stored.fmt2.historicalSinglesOverride !== true) return;
  if ((stored.teamSize !== 1 && stored.teamSize !== '1') ||
      requestedTeamSize !== stored.teamSize) {
    throw new HttpsError('failed-precondition', 'O formato individual histórico não pode mudar de modalidade.');
  }
}

function validateCompletedMixedIdentity(stored, requestedTeamSize, HttpsError) {
  if (!stored || !stored.fmt2 || stored.fmt2.completedMixedGroupOnly !== true) return;
  const phase = Array.isArray(stored.phases) && stored.phases.length === 1 ? stored.phases[0] : null;
  if (stored.status !== 'finished' || stored.sport !== 'Futevôlei' ||
      stored.teamSize !== 2 || requestedTeamSize !== stored.teamSize ||
      stored.enrollmentMode !== 'misto' ||
      stored.format !== 'Fase de Grupos + Eliminatórias' ||
      stored.gruposCount !== 2 || stored.gruposClassified !== 4 ||
      stored.drawMode !== 'sorteio' || stored.manualPairing !== 'open' ||
      stored.politicaDaChave != null ||
      stored.mixedPairingSeparated !== false ||
      !Array.isArray(stored.matches) || stored.matches.length !== 0 ||
      !phase || phase.kind !== 'classification' ||
      phase.formatCode !== 'classification_groups' ||
      phase.format !== 'Fase de Grupos + Eliminatórias' ||
      phase.fixedPairs !== true || phase.gruposCount !== 2 ||
      phase.gruposClassified !== 4 || phase.drawMode !== 'sorteio' ||
      !phase.classification || phase.classification.structure !== 'groups') {
    throw new HttpsError('failed-precondition', 'O formato misto histórico não pode mudar de modalidade.');
  }
}

function validateNewFormatIntent(fmt2, HttpsError, stored, requestedTeamSize, categories, population) {
  if (!fmt2 || typeof fmt2 !== 'object' || Array.isArray(fmt2)) {
    throw new HttpsError('invalid-argument', 'Configuração de formato inválida.');
  }
  if (fmt2.thirdPlacePolicy !== undefined || fmt2.eliminatoria && fmt2.eliminatoria.thirdPlacePolicy !== undefined)
    throw new HttpsError('invalid-argument','A política de terceiro lugar é compilada pelo servidor.');
  population = population || (category => stored ? require('./vendor/super-eight-core').categoryPopulation(stored, category) : 0);
  const third = fmt2.eliminatoria?.thirdPlaceEnabled;
  if (third !== undefined && (typeof third !== 'boolean' || !require('./vendor/group-alternation').eightConfig(fmt2,population))) {
    throw new HttpsError('invalid-argument', 'A opção de terceiro lugar é exclusiva do Super 8 e do Fast 8.');
  }
  const prev = stored?.fmt2;
  const previousRanking = prev?.teamCompetition;
  let incomingRanking = fmt2.teamCompetition;
  if (previousRanking?.rankingDecisionVersion === 1 && incomingRanking === undefined) {
    fmt2.teamCompetition = JSON.parse(JSON.stringify(previousRanking));
    incomingRanking = fmt2.teamCompetition;
  }
  if (previousRanking?.rankingDecisionVersion === 1 && incomingRanking &&
      typeof incomingRanking === 'object' && !Array.isArray(incomingRanking) &&
      !Object.hasOwn(incomingRanking, 'rankingDecisionVersion')) {
    // Cliente em cache reenvia defaults sem conhecer a decisão já publicada.
    incomingRanking.rankingDecisionVersion = 1;
    incomingRanking.aggregation = previousRanking.aggregation;
    incomingRanking.classificationUnit = previousRanking.classificationUnit;
  }
  if (incomingRanking && typeof incomingRanking === 'object' && !Array.isArray(incomingRanking) &&
      Object.hasOwn(incomingRanking, 'rankingDecisionVersion')) {
    if (incomingRanking.rankingDecisionVersion !== 1 || incomingRanking.enabled !== true ||
        !['overall', 'per_category'].includes(incomingRanking.aggregation) ||
        !['team', 'pair'].includes(incomingRanking.classificationUnit) ||
        fmt2.classifAtiva === false) {
      throw new HttpsError('invalid-argument', 'Escolha de classificação por times inválida.');
    }
  }
  // `null` é remoção explícita antes do sorteio; ausência é eco de cliente antigo.
  if (Object.hasOwn(fmt2, 'titleRankingAwards') && fmt2.titleRankingAwards === null) {
    delete fmt2.titleRankingAwards;
  } else {
    if (Array.isArray(prev?.titleRankingAwards) && !Object.hasOwn(fmt2, 'titleRankingAwards')) {
      fmt2.titleRankingAwards = JSON.parse(JSON.stringify(prev.titleRankingAwards));
    }
  }
  if (Object.hasOwn(fmt2, 'titleRankingAwards')) {
    const awards = fmt2.titleRankingAwards;
    if (!Array.isArray(awards) || awards.length < 1 || awards.length > 2 ||
        fmt2.classifAtiva === false ||
        !Array.isArray(fmt2.rotationCategoryRules) ||
        !fmt2.rotationCategoryRules.some(rule => rule?.destination === 'ranking') ||
        awards.some((award, index) => !award || typeof award !== 'object' || Array.isArray(award) ||
          Object.keys(award).some(key => !['rank', 'titleName'].includes(key)) ||
          award.rank !== index + 1 || typeof award.titleName !== 'string' ||
          !award.titleName.trim() || award.titleName !== award.titleName.trim() ||
          award.titleName.length > 60 || /[\x00-\x1f\x7f]/.test(award.titleName))) {
      throw new HttpsError('invalid-argument', 'Títulos do ranking inválidos. Configure o primeiro e, se desejar, o segundo lugar.');
    }
  }
  if (Array.isArray(prev?.finalPairIndividualAwards) && !Object.hasOwn(fmt2, 'finalPairIndividualAwards')) {
    fmt2.finalPairIndividualAwards = JSON.parse(JSON.stringify(prev.finalPairIndividualAwards));
  }
  if (Object.hasOwn(fmt2, 'finalPairIndividualAwards')) {
    const rules = fmt2.finalPairIndividualAwards;
    const available = new Set(categories || stored?.combinedCategories || []);
    const seen = new Set();
    if (!Array.isArray(rules) || rules.length > 32 || rules.some(rule => {
      if (!rule || typeof rule !== 'object' || Array.isArray(rule) ||
          Object.keys(rule).some(key => !['category','source','firstTitle','secondTitle'].includes(key)) ||
          typeof rule.category !== 'string' || !rule.category || rule.category !== rule.category.trim() ||
          !available.has(rule.category) || seen.has(rule.category) ||
          !Array.isArray(fmt2.rotationCategoryRules) ||
          !fmt2.rotationCategoryRules.some(entry => entry?.category === rule.category && entry.destination === 'elimination') ||
          fmt2.disputa !== 'dupla' || fmt2.classifAtiva === false || fmt2.eliminatoria?.ativa !== true ||
          rule.source !== 'previous_classification') return true;
      seen.add(rule.category);
      return ['firstTitle','secondTitle'].some(key => typeof rule[key] !== 'string' ||
        !rule[key].trim() || rule[key] !== rule[key].trim() || rule[key].length > 60 ||
        /[\x00-\x1f\x7f]/.test(rule[key]));
    })) {
      throw new HttpsError('invalid-argument', 'Títulos individuais da final inválidos. Confira categoria, fonte e nomes.');
    }
  }
  if(Array.isArray(fmt2.rotationCategoryRules)) fmt2.rotationCategoryRules.forEach(rule=>{
    const old=prev?.rotationCategoryRules?.find(row=>row.category===rule.category);
    if(old && Object.hasOwn(old,'groupAlternation') && !Object.hasOwn(rule,'groupAlternation')) rule.groupAlternation=old.groupAlternation;
  });
  if(prev?.eliminatoria?.semeadura==='grupos' && fmt2.eliminatoria?.semeadura!=='grupos' &&
      fmt2.eliminatoria?.groupCrossChangeConfirmed!==true)
    throw new HttpsError('failed-precondition','Atualize o aplicativo e escolha explicitamente a semeadura para alterar o cruzamento por grupos.');
  const crossError=require('./draw-core')._window.FORMAT2.groupCrossError(fmt2);
  if(crossError) throw new HttpsError('invalid-argument',crossError);
  population = population || (category => stored ? require('./vendor/super-eight-core').categoryPopulation(stored, category) : 0);
  const storedRules = prev?.groupCategoryRules;
  if (prev?.classificationSliderMode && fmt2.parceria===prev.parceria && !Object.hasOwn(fmt2,'classificationSliderMode'))
    fmt2.classificationSliderMode=prev.classificationSliderMode;
  if (prev?.eliminatoria?.formationSliderMode && fmt2.eliminatoria?.formationCategoryRules && !Object.hasOwn(fmt2.eliminatoria,'formationSliderMode'))
    fmt2.eliminatoria.formationSliderMode=prev.eliminatoria.formationSliderMode;
  if (typeof prev?.rotationAllowRepeatPartners === 'boolean' && !Object.hasOwn(fmt2, 'rotationAllowRepeatPartners') &&
      fmt2.parceria === 'rotation_groups_8') fmt2.rotationAllowRepeatPartners = prev.rotationAllowRepeatPartners;
  if (Object.hasOwn(fmt2, 'rotationAllowRepeatPartners') &&
      (typeof fmt2.rotationAllowRepeatPartners !== 'boolean' || fmt2.rotationAllowRepeatPartners && fmt2.parceria !== 'rotation_groups_8')) {
    throw new HttpsError('invalid-argument', 'Permitir repetir parceiros exige uma escolha válida no rodízio de oito.');
  }
  if (fmt2.rotationTable != null) {
    const tableError = require('./draw-core')._window.FORMAT2.rotationTableError(fmt2);
    if (tableError) throw new HttpsError('invalid-argument', 'fmt2.rotationTable: ' + tableError);
  }
  const maxRotation = fmt2.rotationAllowRepeatPartners === true ? 128 : 7;
  if (fmt2.parceria === 'rotation_groups_8' && Number(fmt2.rodadas?.n) > maxRotation) {
    throw new HttpsError('invalid-argument', 'O número de jogos por atleta excede a política de repetição escolhida.');
  }
  if (typeof prev?.classificationSchedule?.allowRepeat === 'boolean' &&
      fmt2.classifAtiva !== false && (fmt2.disputa === 'individual' || fmt2.parceria === 'fixa')) {
    if (!Object.hasOwn(fmt2, 'classificationSchedule')) fmt2.classificationSchedule = prev.classificationSchedule;
    else if (fmt2.classificationSchedule && typeof fmt2.classificationSchedule === 'object' && !Object.hasOwn(fmt2.classificationSchedule, 'allowRepeat'))
      fmt2.classificationSchedule.allowRepeat = prev.classificationSchedule.allowRepeat;
  }
  if (fmt2.classificationSchedule && Object.hasOwn(fmt2.classificationSchedule, 'allowRepeat') &&
      (typeof fmt2.classificationSchedule.allowRepeat !== 'boolean' || fmt2.classificationSchedule.gamesPerUnit > 128 ||
        fmt2.rodadas?.turnos === 'ida_volta' || fmt2.parceria === 'rotation_groups_8')) {
    throw new HttpsError('invalid-argument', 'A agenda por quantidade de jogos exige de 1 a 128 jogos, turno único e uma política de repetição válida.');
  }
  // Edições de clientes anteriores podem reenviar o envelope completo sem a extensão.
  // Uma lista vazia explícita é a intenção de remover a personalização.
  if (storedRules && storedRules.length && !Object.hasOwn(fmt2, 'groupCategoryRules')) {
    fmt2.groupCategoryRules = storedRules;
  }
  if (Object.hasOwn(fmt2, 'groupCategoryRules')) {
    const rules = fmt2.groupCategoryRules;
    const available = new Set(categories || (stored && stored.combinedCategories) || []);
    if (!Array.isArray(rules) || (rules.length && (rules.length !== available.size || available.size < 2 ||
        fmt2.classifAtiva === false || fmt2.teamCompetition?.enabled ||
        (fmt2.disputa !== 'individual' && !['fixa', 'rotation_groups_8'].includes(fmt2.parceria)) ||
        fmt2.rodadas?.modo === 'fixo' && fmt2.parceria !== 'rotation_groups_8' || fmt2.rodadas?.turnos === 'ida_volta'))) {
      throw new HttpsError('invalid-argument', 'As regras de grupos por categoria exigem uma classificatória em grupos de ida e as categorias atuais.');
    }
    for (const rule of rules) {
      const formation = rule && rule.groupFormation;
      const previousRule = Array.isArray(storedRules) && rule && storedRules.find(entry => entry.category === rule.category);
      if (rule && fmt2.parceria !== 'rotation_groups_8' && typeof previousRule?.allowRepeat === 'boolean' && !Object.hasOwn(rule, 'allowRepeat')) rule.allowRepeat = previousRule.allowRepeat;
      if (!rule || !available.delete(rule.category) ||
          Object.keys(rule).some(key => !['category','groupFormation','gamesPerUnit','allowRepeat'].includes(key)) ||
          !formation || Object.keys(formation).some(key => !['mode','value'].includes(key)) ||
          !['size','count'].includes(formation.mode) || !Number.isSafeInteger(formation.value) ||
          formation.value < (formation.mode === 'count' ? 1 : 2) || formation.value > 128 ||
          ('allowRepeat' in rule && (typeof rule.allowRepeat !== 'boolean' || fmt2.parceria === 'rotation_groups_8')) ||
          ('gamesPerUnit' in rule && (fmt2.parceria === 'rotation_groups_8' ||
            !Number.isSafeInteger(rule.gamesPerUnit) || rule.gamesPerUnit < 1 || rule.gamesPerUnit > 128))) {
        throw new HttpsError('invalid-argument', 'Categoria, formação ou quantidade de jogos por unidade inválida.');
      }
    }
  }
  const teamFormation = fmt2.teamCompetition?.schedule?.groupFormationByCategory;
  if (teamFormation != null) {
    const available = categories || stored?.combinedCategories || [];
    const names = available.length ? available : [''];
    if (!fmt2.teamCompetition.enabled || !teamFormation || typeof teamFormation!=='object' || Array.isArray(teamFormation) ||
        Object.keys(teamFormation).length!==names.length || Object.keys(teamFormation).some(cat=>!names.includes(cat)))
      throw new HttpsError('invalid-argument','Confira a formação dos grupos nas categorias dos times.');
    for (const cat of names) {
      const f=teamFormation[cat], g=fmt2.teamCompetition.schedule.gamesPerPairByCategory?.[cat];
      if (!f || Object.keys(f).some(k=>!['mode','value'].includes(k)) || !['count','size'].includes(f.mode) ||
          !Number.isInteger(f.value) || f.value<(f.mode==='count'?1:2) || f.value>128 || !Number.isInteger(g) || g<1 || g>128)
        throw new HttpsError('invalid-argument','Formação ou quantidade de jogos por dupla inválida.');
      const n=population(cat) || 2*Number(fmt2.teamCompetition.teamCount || 0)*(fmt2.teamCompetition.schedule.pairsPerTeamByCategory?.[cat] || 1);
      const groups=f.mode==='count'?f.value:Math.ceil(n/(2*f.value));
      if ((n && (n%2 || Math.floor(n/(2*groups))<=g || (n/2)%groups && g%2 || Math.floor(n/(2*groups))*g%2)) ||
          (!n && f.mode==='size' && f.value<=g)) throw new HttpsError('invalid-argument','A formação escolhida não permite essa quantidade de jogos por dupla.');
    }
  }
  const cuts=[[fmt2,prev,'qualificationCategoryRules'],[fmt2.eliminatoria,prev?.eliminatoria,'formationQualificationCategoryRules']];
  for (const [owner,previous,key] of cuts) {
    if (previous?.[key]?.length && !Object.hasOwn(owner || {},key))
      throw new HttpsError('failed-precondition','Atualize a ficha para preservar as cotas de classificados.');
    if (Object.hasOwn(owner || {},key) && !Array.isArray(owner[key]))
      throw new HttpsError('invalid-argument','A cota de classificados exige uma lista por categoria.');
  }
  if (cuts.some(([owner,,key])=>owner?.[key]?.length)) {
    const error=require('./draw-core')._window.FORMAT2.qualificationError(fmt2,categories || stored?.combinedCategories,population,stored?.sport);
    if (error) throw new HttpsError('invalid-argument',error);
  }
  const genericRotation = fmt2.parceria === 'rotation_groups';
  if (prev?.parceria === 'rotation_groups' && !Object.hasOwn(fmt2, 'rotationCategoryRules')) {
    throw new HttpsError('failed-precondition','Atualize a ficha para editar as regras de rodízio por categoria.');
  }
  const formationRules = fmt2.eliminatoria?.formationCategoryRules;
  if (prev?.eliminatoria?.formationCategoryRules && !Object.hasOwn(fmt2.eliminatoria || {}, 'formationCategoryRules'))
    throw new HttpsError('failed-precondition','A configuração da segunda classificatória deve ser preservada.');
  if (genericRotation || fmt2.rotationCategoryRules != null) validateRotation(fmt2.rotationCategoryRules, genericRotation, false);
  if (formationRules != null) validateRotation(formationRules, true, true);
  function validateRotation(rules, generic, second) {
    const available = new Set(categories || stored?.combinedCategories || []);
    if (generic && !available.size) available.add('');
    if ((!generic && fmt2.parceria !== 'rotation_groups_8') || fmt2.disputa !== 'dupla' || (fmt2.classifAtiva === false && !second) ||
        fmt2.teamCompetition?.enabled || !Array.isArray(rules) || !rules.length ||
        (generic ? rules.length !== available.size : available.size < 2) ||
        (second && (!fmt2.eliminatoria?.ativa || !fmt2.eliminatoria?.openReiRainha))) {
      throw new HttpsError('invalid-argument','Confira as categorias e as fases do rodízio.');
    }
    const seen = new Set();
    for (const rule of rules) {
      const keys = generic ? ['category','groupFormation','rounds','destination','allowRepeatPartners'] : ['category','rounds','destination'];
      if(!second) keys.push('groupAlternation');
      const formation = rule?.groupFormation;
      if (generic && (!formation || Object.keys(formation).some(k => !['mode','value'].includes(k)) ||
          !['count','size'].includes(formation.mode) || !Number.isInteger(formation.value) ||
          formation.value < (formation.mode === 'count' ? 1 : 4) || formation.value > 128 || typeof rule.allowRepeatPartners !== 'boolean')) {
        throw new HttpsError('invalid-argument', 'Quantidade de grupos, pessoas por grupo ou política de parceiros inválida.');
      }
      if (!rule || Object.keys(rule).some(key => !keys.includes(key)) || typeof rule.category !== 'string' || !available.has(rule.category) || seen.has(rule.category) ||
          !Number.isInteger(rule.rounds) || rule.rounds < 1 || rule.rounds > (generic ? 128 : maxRotation) ||
          !['ranking', 'elimination'].includes(rule.destination) || second && rule.destination !== 'elimination' ||
          (rule.destination === 'elimination' && !(fmt2.eliminatoria && fmt2.eliminatoria.ativa === true))) {
        throw new HttpsError('invalid-argument', 'Categoria, número de partidas ou destino do rodízio inválido.');
      }
      seen.add(rule.category);
      if(rule.groupAlternation!==undefined && typeof rule.groupAlternation!=='boolean')
        throw new HttpsError('invalid-argument','Alternar grupos deve ser ativado ou desativado por categoria.');
      if(rule.groupAlternation===true) {
        const sizes=require('./draw-core')._window.FORMAT2.resolveGroupFormation(formation || {mode:'size',value:8},population(rule.category),1).sizes;
        const status=require('./vendor/group-alternation').categoryEligibility(rule,sizes);
        if(!status.eligible) throw new HttpsError('invalid-argument',(rule.category?rule.category+' · ':'')+status.reason);
      }
      if (generic) {
        const error = require('./vendor/super-eight-core').formationError(rule, second ? 0 : population?.(rule.category) || 0);
        if (error) throw new HttpsError('invalid-argument', (rule.category ? rule.category + ' · ' : '') + error);
      }
    }
  }
  const historicalField = explicitValue(fmt2, 'historicalSinglesOverride');
  const storedHistorical = !!(stored && stored.fmt2 && stored.fmt2.historicalSinglesOverride === true);
  if (storedHistorical && (!historicalField.present || historicalField.value !== true)) {
    throw new HttpsError('failed-precondition', 'Atualize o app para editar este torneio.');
  }
  if (historicalField.present) {
    if (historicalField.value !== true) {
      throw new HttpsError('invalid-argument', 'Valor de formato inválido em fmt2.historicalSinglesOverride.');
    }
    if (!storedHistorical) {
      throw new HttpsError('failed-precondition', 'Atualize o app para editar este torneio.');
    }
    if (fmt2.disputa !== 'individual') {
      throw new HttpsError('invalid-argument', 'Formato individual histórico exige disputa individual.');
    }
    validateHistoricalSinglesIdentity(stored, requestedTeamSize, HttpsError);
  }
  const mixedField = explicitValue(fmt2, 'completedMixedGroupOnly');
  const storedMixed = !!(stored && stored.fmt2 && stored.fmt2.completedMixedGroupOnly === true);
  if (storedMixed && (!mixedField.present || mixedField.value !== true)) {
    throw new HttpsError('failed-precondition', 'Atualize o app para editar este torneio.');
  }
  if (mixedField.present) {
    if (mixedField.value !== true) {
      throw new HttpsError('invalid-argument', 'Valor de formato inválido em fmt2.completedMixedGroupOnly.');
    }
    if (!storedMixed) {
      throw new HttpsError('failed-precondition', 'Atualize o app para editar este torneio.');
    }
    if (fmt2.disputa !== 'dupla') {
      throw new HttpsError('invalid-argument', 'Formato misto histórico exige disputa em dupla.');
    }
    validateCompletedMixedIdentity(stored, requestedTeamSize, HttpsError);
  }
  // Um contêiner explicitamente enviado não pode sumir durante a validação
  // dos filhos e reaparecer como default no compilador tolerante de legado.
  for (const path of ['rodadas', 'classificationPairing', 'eliminatoria', 'rankingSitOutScoring', 'groupFormation']) {
    const field = explicitValue(fmt2, path);
    if (field.present && (!field.value || typeof field.value !== 'object' ||
        Array.isArray(field.value) || Object.getPrototypeOf(field.value) !== Object.prototype)) {
      throw new HttpsError('invalid-argument', 'Valor de formato inválido em fmt2.' + path + '.');
    }
  }
  const storedGroupFormation = explicitValue(stored && stored.fmt2, 'groupFormation');
  const requestedGroupFormation = explicitValue(fmt2, 'groupFormation');
  if (storedGroupFormation.present && !requestedGroupFormation.present && !(fmt2.parceria === 'rei_rainha' && fmt2.grupos === 1)) {
    throw new HttpsError('failed-precondition', 'Atualize o app para editar a formação dos grupos deste torneio.');
  }
  if (requestedGroupFormation.present &&
      (Object.keys(requestedGroupFormation.value).some(key => !['mode','value'].includes(key)) ||
       !explicitValue(fmt2, 'groupFormation.mode').present ||
       !explicitValue(fmt2, 'groupFormation.value').present)) {
    throw new HttpsError('invalid-argument', 'A formação dos grupos exige escolher o critério e o número.');
  }
  const sitOutScoring = explicitValue(fmt2, 'rankingSitOutScoring');
  const dayPolicy = explicitValue(fmt2, 'teamCompetition.schedule.originDayPolicy');
  if (dayPolicy.present && !['', 'organizer-pair-days'].includes(dayPolicy.value) &&
      (!stored || stored.rulesContractVersion >= 2)) {
    throw new HttpsError('invalid-argument', 'A divisão de duplas por dia precisa ser escolhida no configurador.');
  }
  if (sitOutScoring.present && sitOutScoring.value.mode === 'fixed') {
    const points = explicitValue(fmt2, 'rankingSitOutScoring.points');
    if (!points.present || !Number.isSafeInteger(points.value) || points.value < 0) {
      throw new HttpsError('invalid-argument', 'Valor de formato inválido em fmt2.rankingSitOutScoring.points.');
    }
  }
  for (const [path, allowed] of ENUMS) {
    const field = explicitValue(fmt2, path);
    // Null é normalizado para disputa individual ou, sem disputa explícita,
    // para a parceria fixa da disputa dupla assumida pelo compilador.
    if (!field.present || (path === 'parceria' && field.value === null && (fmt2.disputa === 'individual' || !Object.prototype.hasOwnProperty.call(fmt2, 'disputa')))) continue;
    if (!allowed.includes(field.value)) {
      throw new HttpsError('invalid-argument', 'Valor de formato inválido em fmt2.' + path + '.');
    }
  }
  if (fmt2.eliminatoria && fmt2.eliminatoria.lateEnrollment === 'closed' &&
      fmt2.eliminatoria.newMatchups === true && (!stored || stored.rulesContractVersion >= 2)) {
    throw new HttpsError('invalid-argument', 'Novos confrontos exigem inscrições abertas na fase eliminatória.');
  }
  // O compilador tolerante lê documentos históricos, mas uma intenção nova
  // não pode transformar "3abc" ou 3.5 em três jogos sem avisar o organizador.
  // Não há teto aqui: a edição integral pode reenviar valores antigos acima do
  // alcance atual dos sliders, mesmo quando esse campo não foi alterado.
  const schedule = explicitValue(fmt2, 'classificationSchedule');
  if (schedule.present && schedule.value !== null &&
      (!schedule.value || typeof schedule.value !== 'object' || Array.isArray(schedule.value))) {
    throw new HttpsError('invalid-argument', 'Valor de formato inválido em fmt2.classificationSchedule.');
  }
  if (schedule.present && schedule.value !== null &&
      !explicitValue(fmt2, 'classificationSchedule.gamesPerUnit').present) {
    throw new HttpsError('invalid-argument', 'Valor de formato inválido em fmt2.classificationSchedule.gamesPerUnit.');
  }
  for (const [path, minimum] of INTEGERS) {
    const field = explicitValue(fmt2, path);
    if (!field.present) continue;
    const value = field.value;
    const parsed = typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;
    if (!Number.isSafeInteger(parsed) || parsed < minimum) {
      throw new HttpsError('invalid-argument', 'Valor de formato inválido em fmt2.' + path + '.');
    }
    if (path === 'eliminatoria.linhas' && parsed > 32) {
      throw new HttpsError('invalid-argument', 'São permitidas no máximo 32 chaves paralelas.');
    }
    if (path === 'tieSinglesPoints' && parsed > 99) {
      throw new HttpsError('invalid-argument', 'O desempate de simples aceita de 1 a 99 pontos.');
    }
    if (path === 'groupFormation.value' && (parsed > 128 || (fmt2.groupFormation.mode === 'size' && parsed < 2))) {
      throw new HttpsError('invalid-argument', 'Escolha de 1 a 128 grupos ou de 2 a 128 unidades por grupo.');
    }
    if (path === 'eliminatoria.finalSeriesBestOf' && (parsed > 99 || parsed % 2 !== 1)) {
      throw new HttpsError('invalid-argument', 'A série final exige de 1 a 99 partidas, em número ímpar.');
    }
  }
  if (fmt2.eliminatoria && Number(fmt2.eliminatoria.finalSeriesBestOf || 1) > 1 &&
      fmt2.eliminatoria.grandFinalReset === true) {
    throw new HttpsError('invalid-argument', 'A série final e o reinício da grande final são escolhas alternativas.');
  }
  const elim = fmt2.eliminatoria || {};
  const extra = elim.bestNextByGroup || null;
  if (extra != null && (!extra || typeof extra !== 'object' || Array.isArray(extra))) {
    throw new HttpsError('invalid-argument', 'Vagas extras inválidas.');
  }
  if (extra && Number(extra.count || 0) > 0) {
    if (fmt2.classifAtiva === false || elim.ativa === false || Number(fmt2.grupos || 1) < 2 ||
        fmt2.classifScope !== 'per_group' || elim.qualifyAll === true ||
        elim.lineAssignment === 'rank_ranges' || elim.openReiRainha === true ||
        Number(extra.count) > Number(fmt2.grupos) || Number(extra.destIndex || 0) >= Number(elim.linhas || 1)) {
      throw new HttpsError('invalid-argument', 'Vagas extras exigem grupos comparáveis e uma chave de destino válida.');
    }
    if (fmt2.disputa === 'dupla' && fmt2.parceria && fmt2.parceria !== 'fixa' && Number(extra.count) % 2) {
      throw new HttpsError('invalid-argument', 'Vagas extras individuais precisam formar duplas completas.');
    }
  }
  if (elim.lineAssignment === 'rank_ranges') {
    const ranges = elim.lineRankRanges;
    const lines = Number(elim.linhas || 1);
    if (fmt2.classifAtiva === false || elim.ativa === false || elim.dupla === true || lines < 2 ||
        !Array.isArray(ranges) || ranges.length !== lines) {
      throw new HttpsError('invalid-argument', 'As faixas exigem classificatória e duas ou mais chaves simples.');
    }
    const used = new Set();
    ranges.forEach((range, index) => {
      const from = Number(range && range.from), to = Number(range && range.to);
      if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to < from || to > 999) {
        throw new HttpsError('invalid-argument', 'Faixa inválida na chave ' + (index + 1) + '.');
      }
      const limit = elim.openReiRainha ? Number(elim.reiRainhaCut || 4)
        : (elim.qualifyAll ? 999 : Number(fmt2.classificados || 1));
      if (to > limit) {
        throw new HttpsError('invalid-argument', 'A faixa da chave ' + (index + 1) + ' supera os classificados definidos.');
      }
      if (fmt2.disputa === 'dupla' && fmt2.parceria && fmt2.parceria !== 'fixa' &&
          (to - from + 1) % 2 !== 0) {
        throw new HttpsError('invalid-argument', 'A faixa da chave ' + (index + 1) + ' precisa formar duplas completas.');
      }
      for (let rank = from; rank <= to; rank++) {
        if (used.has(rank)) throw new HttpsError('invalid-argument', 'As faixas de classificação não podem se sobrepor.');
        used.add(rank);
      }
    });
  }
}

module.exports = { validateNewFormatIntent, validateHistoricalSinglesIdentity, validateCompletedMixedIdentity,
  rotationTableRecompileNeeded };
