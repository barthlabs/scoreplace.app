'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateNewFormatIntent, validateHistoricalSinglesIdentity, validateCompletedMixedIdentity,
  rotationTableRecompileNeeded } = require('../functions-autodraw/format-intent-validation-core');
const { makeCreateTournament } = require('../functions-autodraw/tournament-create');
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }

{
  const {scenario}=require('./universal-phase-grid.test');
  const cross=scenario(['Categoria B','Categoria C'],[16,32],[8,8],[7,7],[4,2]);cross.fmt2.eliminatoria.semeadura='grupos';
  assert.doesNotThrow(()=>validateNewFormatIntent(cross.fmt2,HttpsError,null,2,cross.combinedCategories,c=>cross.maxParticipantsByCategory[c]));
  const stale=structuredClone(cross.fmt2);stale.eliminatoria.semeadura='performance';
  assert.throws(()=>validateNewFormatIntent(stale,HttpsError,cross,2),{code:'failed-precondition'});
  stale.eliminatoria.groupCrossChangeConfirmed=true;
  assert.doesNotThrow(()=>validateNewFormatIntent(stale,HttpsError,cross,2));
  for(const quota of [1,3]) {const bad=structuredClone(cross.fmt2);bad.qualificationCategoryRules[0].perGroup=quota;
    assert.throws(()=>validateNewFormatIntent(bad,HttpsError,null,2,cross.combinedCategories,c=>cross.maxParticipantsByCategory[c]),{code:'invalid-argument'});}
  const bad=structuredClone(cross.fmt2);bad.eliminatoria.dupla=true;
  assert.throws(()=>validateNewFormatIntent(bad,HttpsError),{code:'invalid-argument'});
}
const valid = {
  disputa: 'dupla', parceria: 'fixa', formacaoDupla: 'manual',
  groupFormation: { mode: 'count', value: 4 },
  classifScope: 'per_group', rodadas: { modo: 'todos', turnos: 'ida' },
  classificationPairing: { strategy: 'free_draw', rematchPolicy: 'exhaust_cluster_before_repeat' },
  classificationSchedule: { gamesPerUnit: 3, mode: 'structured' },
  eliminatoria: { formacao: 'performance', lateEnrollment: 'inherit', newMatchups: false, linhas: 2 }
};
const fixedTable = require('../functions-autodraw/draw-core')._window.FORMAT2.defaultConfig('Beach Tennis');
{
  const marked = require('../functions-autodraw/draw-core')._window.FORMAT2.defaultConfig('Beach Tennis');
  marked.teamCompetition.enabled = true;
  Object.assign(marked.teamCompetition,{rankingDecisionVersion:1,aggregation:'per_category',classificationUnit:'pair'});
  assert.doesNotThrow(()=>validateNewFormatIntent(structuredClone(marked),HttpsError));
  for(const value of [0,2,'1',null]) {
    const wrong=structuredClone(marked);wrong.teamCompetition.rankingDecisionVersion=value;
    assert.throws(()=>validateNewFormatIntent(wrong,HttpsError),{code:'invalid-argument'});
  }
  for(const change of [{aggregation:'unknown'},{classificationUnit:'unknown'},{enabled:false}]) {
    const wrong=structuredClone(marked);Object.assign(wrong.teamCompetition,change);
    assert.throws(()=>validateNewFormatIntent(wrong,HttpsError),{code:'invalid-argument'});
  }
  const withoutMark=structuredClone(marked);delete withoutMark.teamCompetition.rankingDecisionVersion;
  withoutMark.teamCompetition.aggregation='overall';withoutMark.teamCompetition.classificationUnit='team';
  validateNewFormatIntent(withoutMark,HttpsError,{fmt2:marked});
  assert.equal(withoutMark.teamCompetition.rankingDecisionVersion,1);
  assert.equal(withoutMark.teamCompetition.aggregation,'per_category');
  assert.equal(withoutMark.teamCompetition.classificationUnit,'pair');
  const withoutTeams=structuredClone(marked);delete withoutTeams.teamCompetition;
  validateNewFormatIntent(withoutTeams,HttpsError,{fmt2:marked});
  assert.equal(withoutTeams.teamCompetition.rankingDecisionVersion,1);
  const obsoleteDisable=structuredClone(marked);
  obsoleteDisable.classifAtiva=false;
  delete obsoleteDisable.teamCompetition.rankingDecisionVersion;
  assert.throws(()=>validateNewFormatIntent(obsoleteDisable,HttpsError,{fmt2:marked}),
    {code:'invalid-argument'},
    'cliente antigo não desliga a classificatória e apaga a decisão publicada');
  const locked=require('../functions-autodraw/config-ativa-core');
  const unmarked=structuredClone(marked);delete unmarked.teamCompetition.rankingDecisionVersion;
  assert.equal(locked.fmt2Atualizavel(unmarked,marked).ok,false,
    'criar a decisão após o sorteio é estrutural');
  const changed=structuredClone(marked);changed.teamCompetition.classificationUnit='team';
  assert.equal(locked.fmt2Atualizavel(marked,changed).ok,false,
    'trocar a unidade da classificação após o sorteio é estrutural');
}
fixedTable.parceria = 'rotation_groups_8';
fixedTable.groupFormation = {mode:'size',value:8};
fixedTable.rotationTable = 'fixed_eight_ah';
fixedTable.rodadas.n = 5;
assert.doesNotThrow(() => validateNewFormatIntent(structuredClone(fixedTable), HttpsError));
const groupedFixedTable=structuredClone(fixedTable);
groupedFixedTable.parceria='rotation_groups';
groupedFixedTable.rotationCategoryRules=[{category:'',rounds:5,destination:'ranking',
  groupFormation:{mode:'size',value:8},allowRepeatPartners:false}];
assert.doesNotThrow(()=>validateNewFormatIntent(groupedFixedTable,HttpsError),
  'servidor aceita tabela fixa em rodízio por categoria');
const rankedTitles = structuredClone(groupedFixedTable);
rankedTitles.eliminatoria.ativa = false;
rankedTitles.titleRankingAwards = [{rank:1,titleName:'Rei da Categoria'},
  {rank:2,titleName:'Príncipe da Categoria'}];
assert.doesNotThrow(() => validateNewFormatIntent(structuredClone(rankedTitles), HttpsError));
for (const badAwards of [
  [{rank:2,titleName:'Vice'}],
  [{rank:1,titleName:'Um'},{rank:1,titleName:'Dois'}],
  [{rank:1,titleName:'Um'},{rank:3,titleName:'Três'}],
  [{rank:1,titleName:'<script>'},{rank:2,titleName:'\nControle'}],
  [{rank:1,titleName:'Um',winnerUid:'u1'}],
  []
]) assert.throws(() => validateNewFormatIntent({...rankedTitles,titleRankingAwards:badAwards}, HttpsError),
  {code:'invalid-argument'}, 'servidor recusa título de ranking inválido');
const oldEditor = structuredClone(rankedTitles);
delete oldEditor.titleRankingAwards;
assert.doesNotThrow(() => validateNewFormatIntent(oldEditor, HttpsError, {fmt2:rankedTitles}));
assert.deepEqual(oldEditor.titleRankingAwards, rankedTitles.titleRankingAwards,
  'cliente antigo preserva a escolha persistida');
const removal = {...rankedTitles,titleRankingAwards:null};
assert.doesNotThrow(() => validateNewFormatIntent(removal,HttpsError,{fmt2:rankedTitles}));
assert.equal(Object.hasOwn(removal,'titleRankingAwards'),false,
  'remoção explícita antes do sorteio apaga a política');
assert.doesNotThrow(() => validateNewFormatIntent({...rankedTitles,
  eliminatoria:{...rankedTitles.eliminatoria,ativa:true}}, HttpsError),
  'categorias de ranking podem coexistir com categorias de eliminatória');
const pairAwardFormat = structuredClone(groupedFixedTable);
pairAwardFormat.eliminatoria.ativa = true;
pairAwardFormat.rotationCategoryRules = ['Mista A','Outra'].map((category,index) => ({
  category,rounds:5,destination:index ? 'ranking' : 'elimination',
  groupFormation:{mode:'size',value:8},allowRepeatPartners:false
}));
pairAwardFormat.finalPairIndividualAwards = [{category:'Mista A',source:'previous_classification',
  firstTitle:'Líder da categoria',secondTitle:'Vice da categoria'}];
const pairCategories = ['Mista A','Outra'];
assert.doesNotThrow(() => validateNewFormatIntent(structuredClone(pairAwardFormat), HttpsError,
  null,2,pairCategories));
assert.doesNotThrow(() => validateNewFormatIntent({...pairAwardFormat,finalPairIndividualAwards:[]},
  HttpsError,null,2,pairCategories),'lista vazia desliga a conversão explicitamente');
const oldPairEditor = structuredClone(pairAwardFormat);
delete oldPairEditor.finalPairIndividualAwards;
assert.doesNotThrow(() => validateNewFormatIntent(oldPairEditor,HttpsError,
  {fmt2:pairAwardFormat,combinedCategories:pairCategories},2,pairCategories));
assert.deepEqual(oldPairEditor.finalPairIndividualAwards,pairAwardFormat.finalPairIndividualAwards,
  'cliente antigo preserva a política de títulos individuais');
for (const invalid of [null,
  [{...pairAwardFormat.finalPairIndividualAwards[0],category:'Desconhecida'}],
  [pairAwardFormat.finalPairIndividualAwards[0],pairAwardFormat.finalPairIndividualAwards[0]],
  [{...pairAwardFormat.finalPairIndividualAwards[0],source:'final_match'}],
  [{...pairAwardFormat.finalPairIndividualAwards[0],firstTitle:'\nControle'}],
  [{...pairAwardFormat.finalPairIndividualAwards[0],winnerUid:'u1'}],
  [{...pairAwardFormat.finalPairIndividualAwards[0],category:'Outra'}]
]) assert.throws(() => validateNewFormatIntent({...pairAwardFormat,finalPairIndividualAwards:invalid},
  HttpsError,null,2,pairCategories),{code:'invalid-argument'});
assert.throws(() => validateNewFormatIntent(structuredClone(pairAwardFormat),HttpsError,
  {fmt2:pairAwardFormat,combinedCategories:pairCategories},2,['Mista Renomeada','Outra']),
  {code:'invalid-argument'},'renomear categoria exige atualizar a política antes de salvar');
assert.throws(() => validateNewFormatIntent(structuredClone(pairAwardFormat),HttpsError,
  {fmt2:pairAwardFormat,combinedCategories:pairCategories},2,['Mista e Outra']),
  {code:'invalid-argument'},'mesclar categorias não reaproveita regra de nome antigo');
for (const mutate of [
  cfg => { cfg.rotationTable = 'unknown'; },
  cfg => { cfg.parceria = 'rotation_groups'; cfg.rotationCategoryRules=[{category:'',rounds:6,destination:'ranking',
    groupFormation:{mode:'size',value:8},allowRepeatPartners:false}]; },
  cfg => { cfg.rodadas.n = 4; },
  cfg => { cfg.rotationAllowRepeatPartners = true; }
]) {
  const candidate = structuredClone(fixedTable); mutate(candidate);
  assert.throws(() => validateNewFormatIntent(candidate, HttpsError), error =>
    error.code === 'invalid-argument' && error.message.includes('rotationTable'));
}
assert.throws(() => validateNewFormatIntent({rotationTable:'fixed_eight_ah'}, HttpsError),
  error => error.code === 'invalid-argument' && error.message.includes('rotationTable'));
const oldRepeat = structuredClone(fixedTable); delete oldRepeat.rotationTable;
oldRepeat.rotationAllowRepeatPartners = true;
const proposedWithoutRepeat = structuredClone(fixedTable); delete proposedWithoutRepeat.rotationAllowRepeatPartners;
assert.throws(() => validateNewFormatIntent(proposedWithoutRepeat, HttpsError, {fmt2:oldRepeat}),
  error => error.code === 'invalid-argument' && error.message.includes('rotationTable'),
  'política de repetição guardada também impede tabela fixa');
assert.equal(rotationTableRecompileNeeded({}, undefined), false);
assert.equal(rotationTableRecompileNeeded({}, {}), false);
assert.equal(rotationTableRecompileNeeded({}, fixedTable), true);
assert.equal(rotationTableRecompileNeeded(fixedTable, {...fixedTable}), false);
assert.equal(rotationTableRecompileNeeded(fixedTable, {...fixedTable,rotationTable:null}), true);
assert.equal(rotationTableRecompileNeeded(fixedTable, {...fixedTable,rotationTable:'other'}), true);
assert.equal(rotationTableRecompileNeeded({rotationTable:null}, {}), false);
const activeFormat = require('../functions-autodraw/config-ativa-core');
for (const mutate of [
  cfg => { cfg.finalPairIndividualAwards = []; },
  cfg => { delete cfg.finalPairIndividualAwards; },
  cfg => { cfg.finalPairIndividualAwards[0].firstTitle = 'Alterado'; }
]) {
  const proposed = structuredClone(pairAwardFormat); mutate(proposed);
  assert.equal(activeFormat.fmt2Atualizavel(pairAwardFormat,proposed).ok,false,
    'após o sorteio, a política individual da final não pode mudar');
}
for (const change of [
  cfg => { delete cfg.titleRankingAwards; },
  cfg => { cfg.titleRankingAwards = null; },
  cfg => { cfg.titleRankingAwards[1].rank = 3; },
  cfg => { cfg.titleRankingAwards[1].titleName = 'Outro título'; }
]) {
  const candidate = structuredClone(rankedTitles); change(candidate);
  assert.equal(activeFormat.fmt2Atualizavel(rankedTitles,candidate).ok,false,
    'após sorteio, retirar ou alterar posição/nome de título é estrutural');
}
assert.equal(activeFormat.fmt2Atualizavel(fixedTable,{...fixedTable,rotationTable:null}).ok,false,
  'troca estrutural da tabela é recusada após sorteio');
assert.doesNotThrow(() => validateNewFormatIntent(valid, HttpsError));
assert.doesNotThrow(() => validateNewFormatIntent({ groupFormation: { mode: 'size', value: 8 } }, HttpsError),
  'organizador pode definir tamanho de grupo');
assert.doesNotThrow(() => validateNewFormatIntent({ disputa: 'dupla', parceria: 'rotation_groups_8',
  groupFormation: { mode: 'count', value: 4 }, rodadas: { n: 5 } }, HttpsError),
  'servidor aceita o rodízio A–H junto com a formação genérica por quantidade de grupos');
assert.throws(() => validateNewFormatIntent({ groupFormation: { mode: 'count' } }, HttpsError),
  { code: 'invalid-argument' }, 'formação precisa conter critério e número');
assert.throws(() => validateNewFormatIntent({ groupFormation: { mode: 'count', value: 129 } }, HttpsError),
  { code: 'invalid-argument' }, 'formação tem limite defensivo');
assert.throws(() => validateNewFormatIntent({}, HttpsError,
  { fmt2: { groupFormation: { mode: 'count', value: 4 } } }),
  { code: 'failed-precondition' }, 'edição não pode remover silenciosamente formação persistida');
assert.doesNotThrow(() => validateNewFormatIntent({ tieResolution: 'singles_then_draw' }, HttpsError));
assert.doesNotThrow(() => validateNewFormatIntent({ tieResolution: 'singles_then_draw', tieSinglesPoints: 5,
  tieSinglesMargin: 1 }, HttpsError));
assert.throws(() => validateNewFormatIntent({ tieSinglesPoints: 100 }, HttpsError), { code: 'invalid-argument' });
assert.throws(() => validateNewFormatIntent({ tieSinglesMargin: 3 }, HttpsError), { code: 'invalid-argument' });
assert.doesNotThrow(() => validateNewFormatIntent({ disputa: 'dupla', parceria: 'super_eight' }, HttpsError));
assert.doesNotThrow(() => validateNewFormatIntent({ disputa: 'individual', parceria: null }, HttpsError));
assert.doesNotThrow(() => validateNewFormatIntent({ parceria: null }, HttpsError));
assert.doesNotThrow(() => validateNewFormatIntent({ eliminatoria: { ativa: false } }, HttpsError));
assert.doesNotThrow(() => validateNewFormatIntent({ eliminatoria: { linhas: 3 } }, HttpsError));
assert.doesNotThrow(() => validateNewFormatIntent({ eliminatoria: { linhas: 5 } }, HttpsError));
assert.doesNotThrow(() => validateNewFormatIntent({ teamCompetition: { schedule: {
  originDayPolicy: 'organizer-pair-days' } } }, HttpsError));
assert.throws(() => validateNewFormatIntent({ teamCompetition: { schedule: {
  originDayPolicy: 'female-light-organization-final' } } }, HttpsError), { code: 'invalid-argument' });
assert.doesNotThrow(() => validateNewFormatIntent({ teamCompetition: { schedule: {
  originDayPolicy: 'female-light-organization-final' } } }, HttpsError,
{ rulesContractVersion: 1 }), 'a política antiga só é lida em torneios históricos');
assert.doesNotThrow(() => validateNewFormatIntent({ eliminatoria: { finalSeriesBestOf: 9 } }, HttpsError));
assert.throws(() => validateNewFormatIntent({ eliminatoria: { finalSeriesBestOf: 4 } }, HttpsError), { code: 'invalid-argument' });
assert.throws(() => validateNewFormatIntent({ eliminatoria: { finalSeriesBestOf: 3, grandFinalReset: true } }, HttpsError), { code: 'invalid-argument' });
assert.throws(() => validateNewFormatIntent({ eliminatoria: { lateEnrollment: 'closed', newMatchups: true } }, HttpsError),
  { code: 'invalid-argument', message: 'Novos confrontos exigem inscrições abertas na fase eliminatória.' });
assert.throws(() => validateNewFormatIntent({ eliminatoria: { lateEnrollment: 'closed', newMatchups: true } },
  HttpsError, { rulesContractVersion: 2 }), { code: 'invalid-argument' });
assert.doesNotThrow(() => validateNewFormatIntent({ eliminatoria: { lateEnrollment: 'closed', newMatchups: true } },
  HttpsError, { rulesContractVersion: 1 }), 'eco de configuração histórica não é migração implícita');
assert.doesNotThrow(() => validateNewFormatIntent({ classificationSchedule: null, rodadas: { modo: 'todos' } }, HttpsError));
assert.doesNotThrow(() => validateNewFormatIntent({ grupos: 20, classificationPairing: { clusterSize: 100 } }, HttpsError), 'não impõe teto novo em edição histórica');
assert.doesNotThrow(() => validateNewFormatIntent({ grupos: '20', classificationSchedule: { gamesPerUnit: '3' } }, HttpsError));

const historicalSingles = { disputa: 'individual', historicalSinglesOverride: true };
const storedSingles = { teamSize: 1, fmt2: historicalSingles };
assert.doesNotThrow(() => validateNewFormatIntent(historicalSingles, HttpsError, storedSingles, 1));
assert.doesNotThrow(() => validateHistoricalSinglesIdentity(storedSingles, 1, HttpsError));
for (const requested of ['1', '01', ' 1', 2, '2']) {
  assert.throws(() => validateNewFormatIntent(historicalSingles, HttpsError, storedSingles, requested),
    { code: 'failed-precondition' });
  assert.throws(() => validateHistoricalSinglesIdentity(storedSingles, requested, HttpsError),
    { code: 'failed-precondition' });
}
assert.doesNotThrow(() => validateHistoricalSinglesIdentity({ teamSize: '1', fmt2: historicalSingles }, '1', HttpsError));
assert.throws(() => validateHistoricalSinglesIdentity({ teamSize: '1', fmt2: historicalSingles }, 1, HttpsError),
  { code: 'failed-precondition' });
assert.throws(() => validateNewFormatIntent(historicalSingles, HttpsError, undefined, undefined),
  { code: 'failed-precondition', message: 'Atualize o app para editar este torneio.' });
assert.throws(() => validateNewFormatIntent({ disputa: 'individual' }, HttpsError, storedSingles, 1),
  { code: 'failed-precondition', message: 'Atualize o app para editar este torneio.' });
for (const value of [null, false, 'true', 1]) {
  assert.throws(() => validateNewFormatIntent({ disputa: 'individual', historicalSinglesOverride: value }, HttpsError),
    { code: 'invalid-argument' });
}
assert.throws(() => validateNewFormatIntent({ disputa: 'dupla', historicalSinglesOverride: true }, HttpsError, storedSingles, 1),
  { code: 'invalid-argument' });
assert.throws(() => validateNewFormatIntent(historicalSingles, HttpsError, { fmt2: historicalSingles }, 1),
  { code: 'failed-precondition' });

for (const [patch, field] of [
  [{ disputa: 'equipe' }, 'disputa'],
  [{ parceria: 'aleatoria' }, 'parceria'],
  [{ tieResolution: 'new_draw' }, 'tieResolution'],
  [{ rodadas: { modo: 'infinito' } }, 'rodadas.modo'],
  [{ classificationPairing: { strategy: 'desconhecida' } }, 'classificationPairing.strategy'],
  [{ classificationSchedule: { gamesPerUnit: 3, mode: 'structred' } }, 'classificationSchedule.mode'],
  [{ eliminatoria: { linhas: '3abc' } }, 'eliminatoria.linhas'],
  [{ eliminatoria: { semeadura: 'aleatoria' } }, 'eliminatoria.semeadura'],
  [{ eliminatoria: { newMatchups: 'yes' } }, 'eliminatoria.newMatchups']
]) {
  assert.throws(() => validateNewFormatIntent(patch, HttpsError), error =>
    error.code === 'invalid-argument' && error.message.includes('fmt2.' + field), field);
}
assert.throws(() => validateNewFormatIntent([], HttpsError), { code: 'invalid-argument' });
const invalidContainers = ['rodadas', 'classificationPairing', 'eliminatoria', 'groupFormation'].flatMap(field =>
  [null, 'texto', [], 7].map(value => ({ field, fmt2: { [field]: value } })));
for (const { field, fmt2 } of invalidContainers) {
  assert.throws(() => validateNewFormatIntent(fmt2, HttpsError), error =>
    error.code === 'invalid-argument' && error.message.includes('fmt2.' + field), field);
}

for (const [patch, field] of [
  [{ grupos: '3abc' }, 'grupos'], [{ grupos: 3.5 }, 'grupos'],
  [{ grupos: '' }, 'grupos'], [{ grupos: ' 3' }, 'grupos'],
  [{ grupos: '1e2' }, 'grupos'], [{ grupos: 0 }, 'grupos'],
  [{ eliminatoria: { linhas: 0 } }, 'eliminatoria.linhas'],
  [{ eliminatoria: { linhas: 1.5 } }, 'eliminatoria.linhas'],
  [{ classificados: -1 }, 'classificados'], [{ classificados: null }, 'classificados'],
  [{ rodadas: { n: '' } }, 'rodadas.n'], [{ rodadas: { n: 1.5 } }, 'rodadas.n'],
  [{ classificationPairing: { clusterSize: 1 } }, 'classificationPairing.clusterSize'],
  [{ classificationPairing: { clusterSize: Infinity } }, 'classificationPairing.clusterSize'],
  [{ classificationSchedule: {} }, 'classificationSchedule.gamesPerUnit'],
  [{ classificationSchedule: { gamesPerUnit: null } }, 'classificationSchedule.gamesPerUnit'],
  [{ classificationSchedule: { gamesPerUnit: '3abc' } }, 'classificationSchedule.gamesPerUnit'],
  [{ classificationSchedule: { gamesPerUnit: 3.5 } }, 'classificationSchedule.gamesPerUnit'],
  [{ classificationSchedule: [] }, 'classificationSchedule']
]) {
  assert.throws(() => validateNewFormatIntent(patch, HttpsError), error =>
    error.code === 'invalid-argument' && error.message.includes('fmt2.' + field), field);
}
assert.throws(() => validateNewFormatIntent({ eliminatoria: { linhas: 33 } }, HttpsError),
  { code: 'invalid-argument', message: 'São permitidas no máximo 32 chaves paralelas.' });

const server = fs.readFileSync(path.join(__dirname, '..', 'functions-autodraw', 'index.js'), 'utf8');
const cloneStart = server.indexOf('function _clonaConfigDeclarativa(');
const cloneEnd = server.indexOf('function _fasesDeConfiguracaoAtualizaveis(', cloneStart);
assert(cloneStart >= 0 && cloneEnd > cloneStart, 'clone real de configuração encontrado');
const cloneConfig = new Function('HttpsError', server.slice(cloneStart, cloneEnd) +
  '\nreturn _clonaConfigDeclarativa;')(HttpsError);
assert.equal(cloneConfig(null, 0, ['fmt2', 'rodadas']), null);
assert(Array.isArray(cloneConfig([], 0, ['fmt2', 'rodadas'])), 'clone real preserva arrays');
const compiler = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'format2.js'), 'utf8');
const editor = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'format2-ui.js'), 'utf8');
assert.match(compiler, /out\.rodadas\.modo !== 'todos' && out\.rodadas\.modo !== 'fixo'/);
assert.match(editor, /_f2Modo\(\\'fixo\\'\).*_f2Modo\(\\'todos\\'\)/s);
assert.match(compiler, /out\.rodadas\.turnos === 'ida_volta'\) \? 'ida_volta' : 'ida'/);
assert.match(editor, /_f2Turnos\(this\.checked \? \\'ida_volta\\' : \\'ida\\'\)/);
assert.match(compiler, /e\.linhas = Math\.max\(1, Math\.min\(32, parseInt\(e\.linhas, 10\) \|\| 1\)\)/);
assert.match(editor, /type="number"[^\n]*onchange="window\._f2Linhas\(this\.value\)"/);
assert.match(compiler, /mode: value\.mode === 'structured' \? 'structured' : 'free'/);
assert.match(editor, /current\.mode = mode === 'structured' \? 'structured' : 'free'/);
const FORMAT2 = require('../functions-autodraw/draw-core')._window.FORMAT2;
const openingMonarch = FORMAT2.defaultConfig('Beach Tennis');
openingMonarch.classifAtiva = false;
openingMonarch.eliminatoria.openReiRainha = true;
openingMonarch.tieResolution = 'singles_then_draw';
assert.equal(FORMAT2.normalize(openingMonarch).tieResolution, 'singles_then_draw',
  'rodada Rei/Rainha no início da eliminatória preserva a simples de desempate');
const seedingCfg = FORMAT2.defaultConfig('Beach Tennis');
seedingCfg.parceria = 'fixa';
seedingCfg.eliminatoria.formacao = 'performance';
seedingCfg.eliminatoria.semeadura = 'equilibrio';
let seededPhase = FORMAT2.compileToPhases(seedingCfg, { sport: 'Beach Tennis' }).phases.at(-1);
assert.equal(seededPhase.pairingStrategy, 'top');
assert.equal(seededPhase.bracketSeeding, 'balanced', 'organizador escolhe confronto sem mudar pareamento');
seedingCfg.eliminatoria.formacao = 'equilibrio';
seedingCfg.eliminatoria.semeadura = 'performance';
seededPhase = FORMAT2.compileToPhases(seedingCfg, { sport: 'Beach Tennis' }).phases.at(-1);
assert.equal(seededPhase.pairingStrategy, 'balanced');
assert.equal(seededPhase.bracketSeeding, 'seed', 'organizador escolhe pareamento sem mudar confronto');
seedingCfg.eliminatoria.semeadura = 'sorteio';
seededPhase = FORMAT2.compileToPhases(seedingCfg, { sport: 'Beach Tennis' }).phases.at(-1);
assert.equal(seededPhase.bracketSeeding, 'draw', 'sorteio da posição na chave chega à fase');
delete seedingCfg.eliminatoria.semeadura;
seededPhase = FORMAT2.compileToPhases(seedingCfg, { sport: 'Beach Tennis' }).phases.at(-1);
assert.equal(seededPhase.bracketSeeding, 'balanced', 'configuração antiga conserva a semeadura derivada');
seedingCfg.classifAtiva = false;
seedingCfg.eliminatoria.openReiRainha = true;
seedingCfg.eliminatoria.semeadura = 'performance';
assert.equal(FORMAT2.compileToPhases(seedingCfg, { sport: 'Beach Tennis' }).phases[1].bracketSeeding, 'seed',
  'rodada inicial Rei/Rainha também respeita a decisão independente');
const uiHarness = require('./headless');
const uiBox = { innerHTML: '' };
uiHarness.window.document = { getElementById: id => id === 'f2-config-mount' ? uiBox : null };
uiHarness.load('format2-ui.js');
const uiCfg = uiHarness.window.FORMAT2.defaultConfig('Beach Tennis');
uiCfg.parceria = 'fixa';
uiHarness.window._f2MountInForm(uiBox, 'Beach Tennis', uiCfg, { id: 'future-test' });
const teamChoice=structuredClone(uiCfg);
teamChoice.teamCompetition.enabled=true;
uiHarness.window._f2MountInForm(uiBox,'Beach Tennis',teamChoice,{id:'team-choice'});
assert.equal(uiHarness.window._f2GetConfig().teamCompetition.rankingDecisionVersion,undefined,
  'abrir o editor não cria decisão marcada');
uiHarness.window._f2TeamAggregation('overall');
assert.equal(uiHarness.window._f2GetConfig().teamCompetition.rankingDecisionVersion,1,
  'reafirmar Geral registra uma decisão explícita');
uiHarness.window._f2TeamClassificationUnit('pair');
assert.equal(uiHarness.window._f2GetConfig().teamCompetition.classificationUnit,'pair');
const drawnChoice=structuredClone(uiHarness.window._f2GetConfig());
uiHarness.window._f2MountInForm(uiBox,'Beach Tennis',drawnChoice,{id:'team-drawn',matches:[{id:'physical-game'}]});
uiHarness.window._f2TeamAggregation('per_category');
assert.equal(uiHarness.window._f2GetConfig().teamCompetition.aggregation,'overall',
  'handler não altera escopo após sorteio');
uiHarness.window._f2TeamCompetition(false);
assert.equal(uiHarness.window._f2GetConfig().teamCompetition.enabled,true,
  'handler não desliga competição por times após sorteio');
uiHarness.window._f2MountInForm(uiBox, 'Beach Tennis', uiCfg, { id: 'future-test' });
assert.match(uiBox.innerHTML, /Confrontos na chave/, 'organizador vê a decisão de semeadura');
assert.match(uiBox.innerHTML, /Saída escolhida: a classificatória seleciona participantes para a eliminatória/);
const decisionTitles = ['2. 🎯 Fase Classificatória', '3. 🏆 Fase Eliminatória', '4. Revisão das decisões'];
assert.deepStrictEqual(decisionTitles.map(title => uiBox.innerHTML.indexOf(title)).filter(index => index >= 0).length,
  decisionTitles.length, 'o fluxo exibe só as seções que controlam decisões');
assert.deepStrictEqual(decisionTitles.map(title => uiBox.innerHTML.indexOf(title)).slice().sort((a, b) => a - b),
  decisionTitles.map(title => uiBox.innerHTML.indexOf(title)), 'as seções seguem a ordem fixa');
const flowIds = ['Formação dos grupos', 'Inscrição e formação de duplas',
  'f2-phase-dates-slot', 'Por quantidade de rodadas', 'Por intervalo de sorteios', 'id="f2-sched-n"', 'f2-hours-slot'];
const flowPositions = flowIds.map(label => uiBox.innerHTML.indexOf(label));
assert(flowPositions.every(position => position >= 0) &&
  flowPositions.every((position, index) => index === 0 || position > flowPositions[index - 1]),
  'decisões e campos dependentes seguem uma única passada de cima para baixo: ' + JSON.stringify(flowIds.map((label, index) => [label, flowPositions[index]])));
uiHarness.window._f2RoundMethod(true);
assert.match(uiBox.innerHTML, /Por intervalo de sorteios[\s\S]*?Data do 1º sorteio[\s\S]*?Repetir a cada \(dias\)[\s\S]*?id="f2-sched-n"[^>]*disabled/,
  'o intervalo expõe os campos de sorteio antes da quantidade calculada');
uiHarness.window._f2RoundMethod(false);
assert.doesNotMatch(uiBox.innerHTML, /Quem disputa os jogos\?|Como se formam as duplas\?/,
  'perguntas estáticas antigas não ocupam espaço no formulário');
assert.match(uiBox.innerHTML, /Simples[\s\S]*?Duplas[\s\S]*?Inscrição individual[\s\S]*?Dupla formada/,
  'modalidade e inscrição são escolhas explícitas');
assert.match(uiBox.innerHTML, /Número de grupos[\s\S]*?Pessoas por grupo/,
  'organizador pode escolher quantidade de grupos ou tamanho de cada grupo');
const rotationCfg = uiHarness.window.FORMAT2.defaultConfig('Beach Tennis');
rotationCfg.parceria = 'rotation_groups_8';
uiHarness.window._f2MountInForm(uiBox, 'Beach Tennis', rotationCfg, { id: 'rotation-groups-test' });
assert.match(uiBox.innerHTML, /id="f2-rotation-size-0"[^>]*value="8"/);
assert.match(uiBox.innerHTML, /id="f2-rotation-games-0"[^>]*value="5"/);
uiHarness.window._f2RotationSlider(0,0,'groups',4);
assert.equal(uiHarness.window._f2GetConfig().rotationCategoryRules[0].groupFormation.mode,'count');
assert.equal(uiHarness.window._f2GetConfig().rotationCategoryRules[0].groupFormation.value,4);
uiHarness.window._f2MountInForm(uiBox, 'Beach Tennis', uiCfg, { id: 'future-test' });
assert.equal((uiBox.innerHTML.match(/onchange="window\._f2TeamCompetition\(this\.checked\)"/g) || []).length, 1,
  'a decisão de ter times aparece uma vez dentro da classificatória');
uiHarness.window._f2TeamCompetition(true);
assert.equal(uiHarness.window._f2GetConfig().teamCompetition.enabled, true,
  'a escolha antecipada por times chega à configuração do torneio');
assert.match(uiBox.innerHTML, /Pontuação agregada para times/,
  'os detalhes de pontuação surgem após escolher times');
uiHarness.window._f2TeamCompetition(false);
uiHarness.window._f2Semeadura('equilibrio');
assert.equal(uiHarness.window._f2GetConfig().eliminatoria.semeadura, 'equilibrio',
  'o clique persiste na configuração que será enviada ao servidor');
uiHarness.window._f2Semeadura('sorteio');
assert.equal(uiHarness.window._f2GetConfig().eliminatoria.semeadura, 'sorteio',
  'o organizador também pode escolher sorteio da posição na chave');
uiHarness.window._f2Elim(false);
assert.match(uiBox.innerHTML, /Saída escolhida: classificação final de dupla, sem eliminatória/);
assert.match(uiBox.innerHTML, /Não há partida de disputa de 3º e 4º lugar/);
assert.match(uiBox.innerHTML, /3\. 🏆 Fase Eliminatória/, 'o bloco desligado permanece visível');
assert.doesNotMatch(uiBox.innerHTML, /Confrontos na chave/, 'o bloco desligado recolhe as decisões da chave');
uiHarness.window._f2Elim(true);
uiHarness.window._f2ClassifAtiva(false);
assert.match(uiBox.innerHTML, /2\. 🎯 Fase Classificatória/, 'o bloco desligado permanece visível');
assert.doesNotMatch(uiBox.innerHTML, /Pontuação agregada para times/, 'entrada direta recolhe a pontuação de times');
assert.match(uiBox.innerHTML, /3\. 🏆 Fase Eliminatória/, 'entrada direta mantém a eliminatória');
assert.match(uiBox.innerHTML, /Saída escolhida: entrada direta na eliminatória/);
uiHarness.window._f2ElimOpenRR(true);
const openingReview = uiBox.innerHTML.slice(uiBox.innerHTML.indexOf('4. Revisão das decisões'));
assert.match(openingReview, /abertura Rei\/Rainha em grupos, seguida de eliminatória em duplas fixas/);
assert.doesNotMatch(openingReview, /entrada direta|id="f2-estrutura-block"/);
assert.match(uiBox.innerHTML, /Os classificados formam duplas fixas para a chave/);
const mixedCfg = FORMAT2.defaultConfig('Futevôlei');
mixedCfg.disputa = 'dupla';
mixedCfg.parceria = 'fixa';
mixedCfg.classifAtiva = true;
mixedCfg.grupos = 2;
mixedCfg.classificados = 4;
mixedCfg.eliminatoria.ativa = false;
mixedCfg.completedMixedGroupOnly = true;
const mixedCompiled = FORMAT2.compileToPhases(mixedCfg, { sport: 'Futevôlei' });
const storedMixed = { id: 'tour_test', creatorUid: 'owner', sport: 'Futevôlei',
  status: 'finished', matches: [], ...mixedCompiled.topLevel,
  phases: mixedCompiled.phases, fmt2: mixedCompiled.cfg };
assert.doesNotThrow(() => validateNewFormatIntent(storedMixed.fmt2, HttpsError, storedMixed, 2));
assert.doesNotThrow(() => validateCompletedMixedIdentity(storedMixed, 2, HttpsError));
for (const requested of [1, '2']) {
  assert.throws(() => validateCompletedMixedIdentity(storedMixed, requested, HttpsError),
    { code: 'failed-precondition' });
}
for (const [scope, key, value] of [
  ['top', 'teamSize', 1], ['top', 'status', 'active'],
  ['top', 'gruposCount', 3], ['top', 'gruposClassified', 2],
  ['top', 'politicaDaChave', 'bye'],
  ['phase', 'gruposCount', 4], ['phase', 'fixedPairs', false]
]) {
  const wrong = structuredClone(storedMixed);
  (scope === 'top' ? wrong : wrong.phases[0])[key] = value;
  assert.throws(() => validateCompletedMixedIdentity(wrong, wrong.teamSize, HttpsError),
    { code: 'failed-precondition' }, scope + '.' + key);
}
const mixedWithNextPhase = structuredClone(storedMixed);
mixedWithNextPhase.phases.push({ kind: 'elimination' });
assert.throws(() => validateCompletedMixedIdentity(mixedWithNextPhase, 2, HttpsError),
  { code: 'failed-precondition' });
assert.throws(() => validateNewFormatIntent(storedMixed.fmt2, HttpsError),
  { code: 'failed-precondition' }, 'criação não pode forjar marcador');
assert.throws(() => validateNewFormatIntent({ disputa: 'dupla' }, HttpsError, storedMixed, 2),
  { code: 'failed-precondition' }, 'cliente antigo não remove marcador');
assert.throws(() => validateNewFormatIntent({ disputa: 'individual', completedMixedGroupOnly: true },
  HttpsError, storedMixed, 2), { code: 'invalid-argument' });
for (const value of [false, null, 'true']) {
  assert.throws(() => validateNewFormatIntent({ disputa: 'dupla', completedMixedGroupOnly: value },
    HttpsError), { code: 'invalid-argument' });
}
const historical = FORMAT2.normalize({ disputa: 'dupla', parceria: 'antiga', rodadas: { modo: 'legacy' },
  eliminatoria: { linhas: 3, lateEnrollment: 'legacy' } }, 'Beach Tennis');
assert.doesNotThrow(() => validateNewFormatIntent(historical, HttpsError), 'dialeto histórico normalizado pela UI continua editável');
const wideHistorical = FORMAT2.normalize({ grupos: 20, classificationPairing: { clusterSize: 100 } }, 'Beach Tennis');
assert.equal(wideHistorical.grupos, 20);
assert.doesNotThrow(() => validateNewFormatIntent(wideHistorical, HttpsError), 'normalizado histórico com mais de 16 grupos segue editável');
assert.match(server, /validateIntent: require\('\.\/format-intent-validation-core'\)\.validateNewFormatIntent/);
assert.match(server, /formatGate\.validateNewFormatIntent\(patch\.fmt2, HttpsError, t/);

// A callable antiga continua exportada, mas não pode abrir transação ou gravar.
const start = server.indexOf('exports.applyTournamentFormat = onCall(async () => {');
const end = server.indexOf('\nfunction _buildPhaseTieRuntime(', start);
assert(start >= 0 && end > start, 'handler aposentado encontrado');
const handlerSource = server.slice(start, end);
const edit = new Function('onCall', 'HttpsError',
  'const exports = {};\n' + handlerSource + '\nreturn exports.applyTournamentFormat;')(
  fn => fn, HttpsError);
assert.doesNotMatch(handlerSource, /runTransaction|_gravaTorneio|compileToPhases/);

// A terceira entrada de fmt2 é a ficha geral. Extrair o handler literalmente
// evita testar apenas o validador puro e deixar a porta transacional descoberta.
const configStart = server.indexOf('exports.updateTournamentConfiguration = onCall(');
const configEnd = server.indexOf('\n// ─── Ciclo presencial:', configStart);
assert(configStart >= 0 && configEnd > configStart, 'handler real da ficha encontrado');
const configSource = server.slice(configStart, configEnd);
assert(configSource.indexOf('const validatedWindow = patch.scheduleWindow') > -1 &&
  configSource.indexOf('const validatedWindow = patch.scheduleWindow') <
    configSource.indexOf('!Array.isArray(validatedWindow.days)'),
  'a janela efetiva é declarada no escopo antes da validação da grade');
const categoryGuardStart = server.indexOf('async function _assertCategoryConfigBeforeDraw(tx, ref, t, options = {}) {');
const categoryGuardEnd = server.indexOf('\n// Uma lista de rótulos', categoryGuardStart);
assert(categoryGuardStart >= 0 && categoryGuardEnd > categoryGuardStart, 'guarda real de categorias encontrada');
const categoryGuard = new Function('hasDrawnBracket', 'HttpsError', '_tSplit',
  server.slice(categoryGuardStart, categoryGuardEnd) + '\nreturn _assertCategoryConfigBeforeDraw;')(
  () => false, HttpsError, require('../js/views/tournament-split-core.js'));
let configWrites = 0;
let categoryProjections = 0;
let configSplitPart = '';
const configDrawWindow = {};
const activePhases = new Function('HttpsError', '_CONFIG_FASE_ATIVA', '_clonaConfigDeclarativa',
  server.slice(server.indexOf('function _fasesDeConfiguracaoAtualizaveis('),
    server.indexOf('// Pedidos de criação duram 24 horas.', server.indexOf('function _fasesDeConfiguracaoAtualizaveis('))) +
  '\nreturn _fasesDeConfiguracaoAtualizaveis;')(HttpsError,
  new Set(['name', 'startDate', 'endDate', 'roundBounds']), cloneConfig);
let configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis', fmt2: {} };
const configDb = {
  collection: () => ({ doc: id => ({ id, collection: part => ({ part, limit() { return this; } }) }) }),
  runTransaction: async callback => callback({
    get: async ref => ({ empty: ref.part !== configSplitPart,
      docs: ref.part === configSplitPart ? [{ id: 'drawn' }] : [] }),
    set: () => { configWrites++; }, update: () => { configWrites++; },
    create: () => { configWrites++; }, delete: () => { configWrites++; }
  })
};
const configHandler = new Function('onCall', 'HttpsError', 'db', '_CAMPOS_CONFIG_TORNEIO',
  '_CONFIG_ESTRUTURAL', '_CONFIG_FASE_ATIVA', '_clonaConfigDeclarativa', '_assertSandboxDrawOwner', '_leTorneio',
  '_isTournamentAdmin', '_drawFail', 'hasDrawnBracket', '_configAtiva', '_antesDoMotor',
  '_gravaTorneio', '_fasesDeConfiguracaoAtualizaveis', 'drawWindow', 'require',
  '_assertCategoryConfigBeforeDraw', '_categoryDefinitionsForLabels', '_phaseTieCore', 'createHash',
  '_writeCategoryRemoval', '_phaseCallOrder', '_phaseGridPlan', '_drawCheckpoint',
  'const exports = {};\n' + configSource + '\nreturn exports.updateTournamentConfiguration;')(
  (...args) => args.at(-1), HttpsError, configDb, new Set(['fmt2', 'phases', 'name', 'teamSize', 'gruposClassified', 'politicaDaChave', 'genderCategories', 'combinedCategories', 'gameTypes', 'scheduleWindow', 'isPublic', 'membersOnly', 'organizerOnly', 'courtCount', 'gameDuration', 'callTime', 'warmupTime', 'maxParticipantsPerCategory', 'rankingPrimary', 'advancedScoring', 'tiebreakers', 'tiebreakersExcluded']), new Set(['fmt2', 'phases', 'teamSize', 'gruposClassified', 'politicaDaChave', 'gameTypes']), new Set(['name', 'startDate', 'endDate', 'roundBounds']), cloneConfig,
  async () => {}, async () => configTournament, () => true,
  (code, message) => new HttpsError(code, message), t => Array.isArray(t.matches) && t.matches.length > 0,
  require('../functions-autodraw/config-ativa-core'), () => ({}),
  (_tx, _ref, t) => { configWrites++; return { clean: t }; }, activePhases, configDrawWindow,
  require('node:module').createRequire(path.join(__dirname, '..', 'functions-autodraw', 'index.js')),
  categoryGuard, async (_tx, _ref, _t, labels) => {
    categoryProjections++;
    return labels.map((label) => ({ id: 'cat-' + label, label }));
  }, require('../functions-autodraw/phase-tie-core'), require('node:crypto').createHash,
  (_tx, _ref, _t, removal, reservations) => {
    assert.ok(removal == null, 'edição de formato não remove inscrições de categoria');
    assert.ok(reservations == null, 'edição de formato não altera vagas reservadas');
  }, require('../js/domain/phase-call-order.js'), require('../js/domain/phase-grid-plan.js'), require('../functions-autodraw/tournament-draw-checkpoint.js')
);

(async () => {
  await assert.rejects(edit({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', fmt2: { disputa: 'dupla' }
  } }), { code: 'failed-precondition' }, 'cliente antigo não grava pela callable aposentada');
  const openConfigTournament = configTournament;
  configTournament = { ...openConfigTournament, rulesContractVersion: 2, status: 'finished' };
  const writesBeforeFinished = configWrites;
  await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { name: 'Nome alterado após encerramento' }
  } }), { code: 'failed-precondition', message: 'O torneio já foi encerrado; a configuração publicada não pode ser alterada.' });
  assert.equal(configWrites, writesBeforeFinished, 'torneio encerrado não sofre escrita de configuração');
  configTournament = openConfigTournament;
  const interleavedPlan = require('./fixtures/camis-interleaved-plan.js');
  const phaseCallOrder = require('../js/domain/phase-call-order.js');
  const originalOrder = phaseCallOrder.stages({ scheduleWindow: { interleavedPlan } });
  const reordered = originalOrder.map(stage => ({ ...stage }));
  reordered[3].parallel = false;
  configTournament = { ...openConfigTournament, scheduleWindow: { interleavedPlan, days: [] } };
  const writesBeforeOrder = configWrites;
  const orderSaved = await configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { scheduleWindow: { phaseCallOrder: reordered } }
  } });
  assert.equal(orderSaved.ok, true, 'ordem válida é aceita pela função real');
  assert.deepEqual(configTournament.scheduleWindow.phaseCallOrder, reordered);
  assert(configWrites > writesBeforeOrder, 'ordem válida é gravada');
  const invalidOrder = reordered.map(stage => ({ ...stage }));
  invalidOrder[2] = { ...invalidOrder[2], category: invalidOrder[1].category };
  const writesBeforeInvalidOrder = configWrites;
  await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { scheduleWindow: { phaseCallOrder: invalidOrder } }
  } }), { code: 'invalid-argument' }, 'ordem inválida é rejeitada pela função real');
  assert.equal(configWrites, writesBeforeInvalidOrder, 'ordem inválida não escreve');
  const gridModel = require('../js/domain/phase-grid-plan.js');
  const gridDays = [{ day:'2026-11-13', startTime:'08:00', endTime:'21:00' }];
  const proposal = gridModel.suggest({ days:gridDays, courts:2, gameDuration:25, callTime:5,
    warmupTime:5, eliminationPlayMinutes:25,
    categories:[{ name:'Fem Diamante', groups:2 }, { name:'Fem Ouro', groups:2 }] });
  assert.ok(proposal.plan, 'proposta de grade gerada');
  const emptyGridTournament = { ...openConfigTournament, courtCount:2, gameDuration:25, callTime:5, warmupTime:5,
    combinedCategories:['Fem Diamante', 'Fem Ouro'], maxParticipantsPerCategory:8,
    maxParticipants:16, scheduleWindow:{ days:gridDays } };
  configTournament = {...structuredClone(emptyGridTournament),startDate:gridDays[0].day,endDate:gridDays[0].day,
    scheduleWindow:{mode:'organizer',days:gridDays,categoryWindows:[]}};
  const distributionSaved=await configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{categoryDistribution:[{category:'Fem Ouro',mode:'spread'}]}}}});
  assert.equal(distributionSaved.ok,true,'preferência por categoria é gravada pela porta real');
  assert.deepEqual(configTournament.scheduleWindow.categoryDistribution,[{category:'Fem Ouro',mode:'spread'}]);
  const timingSaved=await configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{categoryTimingGroups:[{day:gridDays[0].day,
      categories:['Fem Diamante','Fem Ouro'],align:'start'}]}}}});
  assert.equal(timingSaved.ok,true,'alinhamento é gravado pela porta real');
  assert.equal(configTournament.scheduleWindow.categoryTimingGroups[0].align,'start');
  const timingOrderSaved=await configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{categoryTimingOrders:[{day:gridDays[0].day,
      before:'Fem Diamante',after:'Fem Ouro',boundary:'end'}]}}}});
  assert.equal(timingOrderSaved.ok,true,'ordem entre categorias é gravada pela porta real');
  assert.equal(configTournament.scheduleWindow.categoryTimingOrders[0].boundary,'end');
  const courtSaved=await configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{categoryCourts:[{category:'Fem Diamante',day:gridDays[0].day,courts:[1]}]}}}});
  assert.equal(courtSaved.ok,true,'quadras por categoria são gravadas pela porta real');
  assert.deepEqual(configTournament.scheduleWindow.categoryCourts[0].courts,[1]);
  const openingSaved=await configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{categoryOpenings:[{category:'Fem Diamante',day:gridDays[0].day,
      startTime:'09:00',courts:[1]}]}}}});
  assert.equal(openingSaved.ok,true,'reservas de abertura são gravadas pela porta real');
  await configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{days:gridDays}}}});
  assert.equal(configTournament.scheduleWindow.categoryOpenings[0].startTime,'09:00',
    'patch de cliente antigo que omite abertura preserva a configuração salva');
  await assert.rejects(configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{courtCount:1}}}),{code:'invalid-argument'},
  'reduzir só o total de quadras revalida a restrição já salva');
  const writesBeforeBadCourts=configWrites;
  await assert.rejects(configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{categoryCourts:[{category:'Fem Diamante',day:gridDays[0].day,courts:[1,2]}]}}}}),
  {code:'invalid-argument'},'linha redundante com todas as quadras é rejeitada');
  assert.equal(configWrites,writesBeforeBadCourts);
  const writesBeforeBadOrder=configWrites;
  await assert.rejects(configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{categoryTimingOrders:[
      {day:gridDays[0].day,before:'Fem Diamante',after:'Fem Ouro',boundary:'start'},
      {day:gridDays[0].day,before:'Fem Ouro',after:'Fem Diamante',boundary:'start'}]}}}}),
  {code:'invalid-argument'},'ciclo de ordem é rejeitado');
  assert.equal(configWrites,writesBeforeBadOrder,'ciclo não grava');
  const writesBeforeBadTiming=configWrites;
  await assert.rejects(configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{categoryTimingGroups:[{day:gridDays[0].day,
      categories:['Fem Diamante','Fem Ouro'],align:'unknown'}]}}}}),{code:'invalid-argument'});
  assert.equal(configWrites,writesBeforeBadTiming,'alinhamento inválido não grava');
  const writesBeforeBadDistribution=configWrites;
  await assert.rejects(configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{scheduleWindow:{categoryDistribution:[{category:'Fem Ouro',mode:'inventado'}]}}}}),
  {code:'invalid-argument'});
  assert.equal(configWrites,writesBeforeBadDistribution,'preferência inválida não escreve');
  configTournament = structuredClone(emptyGridTournament);
  const saveProposal = await configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{ days:gridDays, interleavedPlan:{ ...proposal.plan, editorVersion:2 } } } } });
  assert.equal(saveProposal.ok, true, 'proposta nova é gravada antes do sorteio');
  configTournament = structuredClone(emptyGridTournament);
  const divergentTiming = { ...proposal.plan, editorVersion:2,
    eliminationPlayMinutes:30, eliminationMinutes:40 };
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{ days:gridDays, interleavedPlan:divergentTiming } } } }),
  { code:'invalid-argument' }, 'grade nova não pode gravar tempo de jogo diferente do torneio');
  const existingGridTournament = { ...structuredClone(emptyGridTournament),
    scheduleWindow:{ days:gridDays, interleavedPlan:{ ...proposal.plan, editorVersion:2 } } };
  const drawnGridTournament = { ...structuredClone(existingGridTournament), matches:[{ id:'drawn-1' }],
    isPublic:false, membersOnly:false, organizerOnly:true };
  configTournament = structuredClone(drawnGridTournament);
  const visibilityAfterDraw = await configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ isPublic:true, membersOnly:false, organizerOnly:false,
      courtCount:2, gameDuration:25, callTime:5, warmupTime:5,
      maxParticipantsPerCategory:8,
      scheduleWindow:{ interleavedPlan:structuredClone(existingGridTournament.scheduleWindow.interleavedPlan) } } } });
  assert.equal(visibilityAfterDraw.ok, true, 'visibilidade muda após sorteio com insumos idênticos reenviados');
  assert.equal(configTournament.isPublic, true);
  configTournament = structuredClone(drawnGridTournament);
  const legacyPlanBefore = JSON.stringify(configTournament.scheduleWindow.interleavedPlan);
  const nameOnly = await configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ name:'Nome atualizado sem mexer na agenda' } } });
  assert.equal(nameOnly.ok,true,'editar nome não regenera plano legado publicado');
  assert.equal(JSON.stringify(configTournament.scheduleWindow.interleavedPlan),legacyPlanBefore);
  configTournament = structuredClone(drawnGridTournament);
  configTournament.scheduleWindow.mode='organizer';
  configTournament.startDate=gridDays[0].day;
  configTournament.endDate=gridDays[0].day;
  const beforeDistributionAfterDraw=configWrites;
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{categoryDistribution:[{category:'Fem Diamante',mode:'spread'}]} } } }),
  {code:'failed-precondition'},'preferência de categoria não muda após publicar jogos');
  assert.equal(configWrites,beforeDistributionAfterDraw);
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{categoryCourts:[{category:'Fem Diamante',day:gridDays[0].day,courts:[1]}]} } } }),
  {code:'failed-precondition'},'quadras por categoria não mudam após publicar jogos');
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{categoryOpenings:[{category:'Fem Diamante',day:gridDays[0].day,
      startTime:'09:00',courts:[1]}]} } } }),
  {code:'failed-precondition'},'abertura não pode ser adicionada após publicar jogos');
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{categoryTimingOrders:[{day:gridDays[0].day,
      before:'Fem Diamante',after:'Fem Ouro',boundary:'start'}]} } } }),
  {code:'failed-precondition'},'ordem não muda após publicar jogos');
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{categoryTimingGroups:[{day:gridDays[0].day,
      categories:['Fem Diamante','Fem Ouro'],align:'start'}]} } } }),
  {code:'failed-precondition'},'não adiciona alinhamento depois de publicar jogos');
  configTournament = structuredClone(drawnGridTournament);
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ isPublic:true, courtCount:3 } } }),
  error => error.code === 'failed-precondition',
  'alterar uma quadra real continua proibido após sorteio');
  configTournament = structuredClone(existingGridTournament);
  const beforeStaleCategoryPlan = configWrites;
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ combinedCategories:['Fem Diamante', 'Fem Prata'],
      scheduleWindow:{ interleavedPlan:structuredClone(existingGridTournament.scheduleWindow.interleavedPlan) } } } }),
  { code:'invalid-argument', message:'A grade não corresponde às categorias e vagas atuais. Gere uma nova proposta de horários.' },
  'categoria alterada com a grade salva reenviada é recusada pela divergência de assinaturas');
  assert.equal(configWrites, beforeStaleCategoryPlan, 'grade salva reenviada incompatível não escreve');
  assert.deepEqual(configTournament, existingGridTournament, 'a recusa preserva o documento salvo inteiro');
  const renamedProposal = gridModel.suggest({ days:gridDays, courts:2, gameDuration:25, callTime:5,
    warmupTime:5, eliminationPlayMinutes:25,
    categories:[{ name:'Fem Diamante', groups:2 }, { name:'Fem Prata', groups:2 }] });
  configTournament = structuredClone(existingGridTournament);
  const saveRenamedPlan = await configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ combinedCategories:['Fem Diamante', 'Fem Prata'],
      scheduleWindow:{ interleavedPlan:{ ...renamedProposal.plan, editorVersion:2 } } } } });
  assert.equal(saveRenamedPlan.ok, true, 'categoria alterada com grade coerente é aceita antes do sorteio');
  assert.deepEqual(configTournament.combinedCategories, ['Fem Diamante', 'Fem Prata']);
  configTournament = structuredClone(existingGridTournament);
  const beforeStaleWithoutPlan = configWrites;
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ combinedCategories:['Fem Diamante', 'Fem Prata'] } } }),
  { code:'invalid-argument', message:'A grade não corresponde às categorias e vagas atuais. Gere uma nova proposta de horários.' },
  'alterar categoria sem reenviar a grade também é recusado pela divergência de assinaturas');
  assert.equal(configWrites, beforeStaleWithoutPlan, 'categoria com grade antiga não escreve');
  const forged = structuredClone(proposal.plan);
  forged.blocks[0].category = 'Fem Prata';
  const beforeForged = configWrites;
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{ days:gridDays, interleavedPlan:{ ...forged, editorVersion:2 } } } } }),
  { code:'invalid-argument' }, 'proposta com categoria forjada é recusada');
  assert.equal(configWrites, beforeForged, 'proposta inválida não escreve');
  configTournament = { ...structuredClone(emptyGridTournament), maxParticipantsByCategory:{
    'Fem Diamante':'8', 'Fem Ouro':'8'
  } };
  const beforeStringCapacity = configWrites;
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{ days:gridDays, interleavedPlan:{ ...proposal.plan, editorVersion:2 } } } } }),
  { code:'invalid-argument' }, 'a validação estrutural anterior recusa vagas serializadas como texto');
  assert.equal(configWrites, beforeStringCapacity, 'vagas em texto não escrevem');
  configTournament = { ...structuredClone(emptyGridTournament), maxParticipantsByCategory:{
    'Fem Diamante':'10', 'Fem Ouro':'8'
  } };
  const beforeInvalidCapacity = configWrites;
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{ tournamentId:'tour_test',
    patch:{ scheduleWindow:{ days:gridDays, interleavedPlan:{ ...proposal.plan, editorVersion:2 } } } } }),
  { code:'invalid-argument' }, 'vagas que não formam quartetos são recusadas');
  assert.equal(configWrites, beforeInvalidCapacity, 'vagas inválidas não escrevem');
  configTournament = openConfigTournament;
  configWrites = 0;

  let createCompiled = 0, createTransactions = 0;
  const create = makeCreateTournament({
    db: { collection: () => ({ doc: id => ({ id }) }), runTransaction: async () => { createTransactions++; } },
    HttpsError, FieldValue: { serverTimestamp: () => 'now' },
    fields: new Set(['name', 'sport', 'format', 'teamSize', 'fmt2', 'lateEnrollment', 'newMatchups']),
    cloneConfig,
    validateIntent: validateNewFormatIntent,
    compile: () => { createCompiled++; return { topLevel: {}, phases: [], cfg: {} }; },
    boundary: value => ({ persist: value, clean: value }),
    readTournament: async () => null,
    now: () => Date.now()
  });
  await assert.rejects(create({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_' + Date.now() + '_' + 'a'.repeat(32),
    config: { name: 'Teste', sport: 'Beach Tennis', format: 'Liga',
      fmt2: { classificationSchedule: { gamesPerUnit: '3abc' } } }
  } }), error => error.code === 'invalid-argument' && error.message.includes('fmt2.classificationSchedule.gamesPerUnit'));
  assert.equal(createCompiled, 0, 'criação rejeita antes de compilar');
  assert.equal(createTransactions, 0, 'criação rejeita antes da transação');
  await assert.rejects(create({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_' + Date.now() + '_' + 'd'.repeat(32),
    config: { name: 'Entrada fechada', sport: 'Beach Tennis', format: 'Liga',
      lateEnrollment: 'closed', newMatchups: true }
  } }), { code: 'invalid-argument', message: 'Novos confrontos exigem inscrições abertas.' });
  assert.equal(createTransactions, 0, 'combinação incoerente não abre transação');
  await assert.rejects(create({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_' + Date.now() + '_' + 'b'.repeat(32),
    config: { name: 'Individual histórico forjado', sport: 'Futevôlei', format: 'Eliminatórias Simples',
      teamSize: 1, fmt2: historicalSingles }
  } }), { code: 'failed-precondition' });
  assert.equal(createCompiled, 0, 'flag histórica não é criada pelo cliente');
  assert.equal(createTransactions, 0, 'criação com flag não abre transação');
  await assert.rejects(create({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_' + Date.now() + '_' + 'c'.repeat(32),
    config: { name: 'Misto forjado', sport: 'Futevôlei', format: 'Fase de Grupos',
      teamSize: 2, fmt2: storedMixed.fmt2 }
  } }), { code: 'failed-precondition' });
  assert.equal(createTransactions, 0, 'misto forjado não abre transação');
  const invalidScheduleWrites = configWrites;
  await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { fmt2: { disputa: 'dupla', classificationSchedule: { mode: 'structred' } } }
  } }), error => error.code === 'invalid-argument' && error.message.includes('fmt2.classificationSchedule.mode'));
  await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { fmt2: { classificationSchedule: { gamesPerUnit: 3.5 } } }
  } }), error => error.code === 'invalid-argument' && error.message.includes('fmt2.classificationSchedule.gamesPerUnit'));
  assert.equal(configWrites, invalidScheduleWrites, 'edição inválida não escreve');
  for (const { field, fmt2 } of invalidContainers) {
    await assert.rejects(create({ auth: { uid: 'owner' }, data: {
      tournamentId: 'tour_' + Date.now() + '_' + 'a'.repeat(32),
      config: { name: 'Teste', sport: 'Beach Tennis', format: 'Liga', fmt2 }
    } }), error => error.code === 'invalid-argument' && error.message.includes('fmt2.' + field));
    assert.equal(createCompiled, 0, field + ': criação não compila');
    assert.equal(createTransactions, 0, field + ': criação não abre transação');
    const before = configWrites;
    await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
      tournamentId: 'tour_test', patch: { fmt2 }
    } }), error => error.code === 'invalid-argument' && error.message.includes('fmt2.' + field));
    assert.equal(configWrites, before, field + ': edição não escreve');
  }
  const clonedHistorical = cloneConfig(historicalSingles, 0, ['fmt2']);
  assert.equal(clonedHistorical.historicalSinglesOverride, true, 'clone real preserva flag');
  for (const [fmt2, field] of [
    [{ disputa: 'equipe' }, 'disputa'],
    [{ grupos: '3abc' }, 'grupos'],
    [{ rodadas: [] }, 'rodadas']
  ]) {
    configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis', fmt2: {} };
    await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
      tournamentId: 'tour_test', patch: { fmt2 }
    } }), error => error.code === 'invalid-argument' && error.message.includes('fmt2.' + field));
    assert.equal(configWrites, 0, field + ': ficha não escreve');
  }
  for (const schedule of [undefined, { gamesPerUnit: 3, mode: 'free' }]) {
    configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis', fmt2: {} };
    const normalized = FORMAT2.normalize({ disputa: 'dupla', parceria: 'fixa',
      ...(schedule ? { classificationSchedule: schedule } : {}) }, 'Beach Tennis');
    assert.equal(schedule ? normalized.classificationSchedule.gamesPerUnit : normalized.classificationSchedule,
      schedule ? 3 : undefined, 'payload da ficha normalizado pelo compilador real');
    const result = await configHandler({ auth: { uid: 'owner' }, data: {
      tournamentId: 'tour_test', patch: { fmt2: normalized }
    } });
    assert.equal(result.ok, true, 'ficha aceita payload normalizado real');
    assert.equal(result.changed, true);
  }
  // Cliente antigo pode reenviar o fmt2 histórico intacto ao editar outro
  // campo. Não transformar leitura/eco em uma nova intenção de formato.
  const oldUnsorted = { disputa: 'dupla', parceria: 'antiga',
    classificationSchedule: { mode: 'free' } };
  configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis',
    name: 'Antes', fmt2: oldUnsorted };
  const oldReordered = { classificationSchedule: { mode: 'free' }, parceria: 'antiga', disputa: 'dupla' };
  const oldResult = await configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { name: 'Depois', fmt2: oldReordered }
  } });
  assert.equal(oldResult.ok, true, 'nome pode ser editado com formato histórico intacto');
  assert.equal(configTournament.fmt2, oldUnsorted, 'fmt2 histórico não é regravado');
  configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis',
    name: 'Antes', fmt2: null };
  const nullEcho = await configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { name: 'Depois', fmt2: null }
  } });
  assert.equal(nullEcho.ok, true, 'eco de null histórico não bloqueia nome');
  assert.equal(configTournament.fmt2, null, 'null histórico não é regravado');
  configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis',
    name: 'Antes', fmt2: valid };
  const beforeNull = configWrites;
  await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { fmt2: null }
  } }), error => error.code === 'invalid-argument');
  assert.equal(configWrites, beforeNull, 'substituir formato existente por null não escreve');
  const storedHistoricFormat = { ...historicalSingles, parceria: null,
    classificationSchedule: { mode: 'antigo' } };
  configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Futevôlei',
    name: 'Antes', teamSize: 1, fmt2: storedHistoricFormat };
  const echoed = await configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { name: 'Depois', fmt2: structuredClone(storedHistoricFormat) }
  } });
  assert.equal(echoed.ok, true, 'fmt2 idêntico com enum antigo não revalida o envelope');
  assert.equal(configTournament.fmt2, storedHistoricFormat, 'fmt2 salvo permanece intacto');
  const withoutEnvelope = await configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { name: 'Mais um nome' }
  } });
  assert.equal(withoutEnvelope.ok, true, 'editar nome sem fmt2 mantém identidade histórica');
  for (const patch of [{ teamSize: 2 }, { teamSize: '1' },
    { teamSize: 2, fmt2: structuredClone(storedHistoricFormat) }]) {
    const before = configWrites;
    await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
      tournamentId: 'tour_test', patch
    } }), { code: 'failed-precondition' });
    assert.equal(configWrites, before, 'mudança de modalidade não escreve');
  }
  const beforeOldClient = configWrites;
  await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { fmt2: { disputa: 'individual' } }
  } }), { code: 'failed-precondition', message: 'Atualize o app para editar este torneio.' });
  assert.equal(configWrites, beforeOldClient, 'cliente sem flag não apaga a identidade histórica');

  configTournament = structuredClone(storedMixed);
  const sameMixed = await configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { name: 'Nome corrigido', fmt2: structuredClone(storedMixed.fmt2) }
  } });
  assert.equal(sameMixed.ok, true, 'eco do envelope misto preserva edição não estrutural');
  const beforeMixedChange = configWrites;
  for (const patch of [{ teamSize: 1 }, { teamSize: '2' },
    { fmt2: { disputa: 'dupla' } }, { teamSize: 1, fmt2: structuredClone(storedMixed.fmt2) }]) {
    await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
      tournamentId: 'tour_test', patch
    } }), { code: 'failed-precondition' });
    assert.equal(configWrites, beforeMixedChange, 'mudança estrutural mista não escreve');
  }
  assert.equal(configTournament.fmt2.completedMixedGroupOnly, true);
  assert.equal(configTournament.phases.length, 1);

  const historicDrawn = { disputa: 'dupla', parceria: 'antiga',
    eliminatoria: { roundBounds: ['2026-11-01T23:00'] } };
  configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis',
    matches: [{ id: 'jogo-existente' }], fmt2: historicDrawn };
  const deadlineOnly = JSON.parse(JSON.stringify(historicDrawn));
  deadlineOnly.eliminatoria.roundBounds = ['2026-11-02T23:00'];
  const beforeDrawn = configWrites;
  const deadlineResult = await configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { fmt2: deadlineOnly }
  } });
  assert.equal(deadlineResult.ok, true, 'prazo em formato histórico com chave passa');
  assert.equal(configWrites, beforeDrawn + 1);
  assert.deepEqual(configTournament.matches, [{ id: 'jogo-existente' }], 'jogos não mudam');
  const drawnHistoricFormat = { ...historicalSingles,
    eliminatoria: { roundBounds: ['2026-11-01T23:00'] } };
  configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Futevôlei', teamSize: 1,
    matches: [{ id: 'jogo-existente' }], fmt2: drawnHistoricFormat };
  const newDeadline = structuredClone(drawnHistoricFormat);
  newDeadline.eliminatoria.roundBounds = ['2026-11-03T23:00'];
  const drawnSaved = await configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { fmt2: newDeadline }
  } });
  assert.equal(drawnSaved.ok, true, 'prazo de individual histórico sorteado é editável');
  assert.equal(configTournament.fmt2.historicalSinglesOverride, true, 'mescla preserva flag');
  const beforeTypeChange = configWrites;
  await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { teamSize: '1' }
  } }), { code: 'failed-precondition' });
  assert.equal(configWrites, beforeTypeChange, 'ramo sorteado recusa mudança de tipo');
  configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis',
    canonicalRegistrationMigration: { fingerprint: 'native:tour_test', registrationCount: 0 },
    genderCategories: [], combinedCategories: [], categoryDefinitions: [],
    matches: [], groups: [], _nPartes: { matches: 1 }, fmt2: {} };
  const beforeSplit = configWrites;
  await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { genderCategories: ['Feminino'] }
  } }), error => error.code === 'failed-precondition' && /antes do primeiro sorteio/.test(error.message),
  'ficha recusa categoria se os jogos estão só na parte dividida');
  assert.equal(configWrites, beforeSplit, 'recusa sem escrita na ficha');
  assert.equal(categoryProjections, 0, 'categoria sorteada não chega à projeção');
  for (const part of ['matches', 'grupos', 'woClaims']) {
    configSplitPart = require('../js/views/tournament-split-core.js').colecaoDaParte(part);
    configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis',
      canonicalRegistrationMigration: { fingerprint: 'native:tour_test', registrationCount: 0 },
      genderCategories: [], combinedCategories: [], categoryDefinitions: [],
      matches: [], groups: [], _nPartes: {}, fmt2: {} };
    await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: {
      tournamentId: 'tour_test', patch: { genderCategories: ['Feminino'] }
    } }), error => error.code === 'failed-precondition' && /antes do primeiro sorteio/.test(error.message),
    'ficha recusa categoria com contador zero e documento na subcoleção ' + part);
    assert.equal(configWrites, beforeSplit, part + ' dividido não causa escrita');
  }
  configSplitPart = '';
  configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis',
    canonicalRegistrationMigration: { fingerprint: 'native:tour_test', registrationCount: 0 },
    genderCategories: ['Feminino'], combinedCategories: ['Feminino'], categoryDefinitions: [],
    matches: [], groups: [], fmt2: {}, gameTypes: 'simples' };
  const changedGameType = await configHandler({ auth: { uid: 'owner' }, data: {
    tournamentId: 'tour_test', patch: { gameTypes: 'duplas', combinedCategories: ['Feminino Duplas'] }
  } });
  assert.equal(changedGameType.ok, true, 'mudança de tipo pré-sorteio pode recompor categorias');
  assert.equal(categoryProjections, 1, 'mudança de tipo projetou a nova categoria tipada');
  configDrawWindow.FORMAT2 = FORMAT2;
  const plainRotation = structuredClone(fixedTable);
  delete plainRotation.rotationTable;
  const plainCompiled = FORMAT2.compileToPhases(plainRotation,{sport:'Beach Tennis'});
  configTournament = {id:'tour_test',creatorUid:'owner',sport:'Beach Tennis',teamSize:2,
    rulesContractVersion:2,status:'active',fmt2:plainCompiled.cfg,phases:plainCompiled.phases,
    currentPhaseIndex:0,matches:[],rounds:[],groups:[]};
  const configuredTable = await configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{fmt2:structuredClone(fixedTable)}}});
  assert.equal(configuredTable.ok,true,'edição aceita a tabela configurada');
  assert.equal(configTournament.fmt2.rotationTable,'fixed_eight_ah');
  assert.equal(configTournament.phases[0].classification.rotationTable,'fixed_eight_ah',
    'fase é recompilada a partir da escolha nova');
  const turnedOff = structuredClone(configTournament.fmt2);delete turnedOff.rotationTable;
  configTournament.matches=[{id:'published-rotation',phaseIndex:0}];
  const beforePublishedChange=configWrites;
  await assert.rejects(configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{fmt2:turnedOff}}}),{code:'failed-precondition'},
    'tabela de rodízio não muda depois de haver jogos publicados');
  assert.equal(configWrites,beforePublishedChange);
  configTournament.matches=[];
  const unconfiguredTable = await configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{fmt2:turnedOff}}});
  assert.equal(unconfiguredTable.ok,true);
  assert.equal(configTournament.phases[0].classification.rotationTable,undefined,
    'desligar a opção recompila a fase para o algoritmo padrão');
  const badTable = structuredClone(configTournament.fmt2);badTable.rotationTable='other';
  const beforeBadTable = configWrites;
  await assert.rejects(configHandler({auth:{uid:'owner'},data:{tournamentId:'tour_test',
    patch:{fmt2:badTable}}}),error=>error.code==='invalid-argument'&&/rotationTable/.test(error.message));
  assert.equal(configWrites,beforeBadTable,'valor inválido não grava');
  const currentChoice = FORMAT2.defaultConfig('Beach Tennis');
  currentChoice.grupos = 2;
  currentChoice.classifScope = 'per_group';
  const currentFormat = FORMAT2.compileToPhases(currentChoice, { sport: 'Beach Tennis' });
  configTournament = { id: 'tour_test', creatorUid: 'owner', sport: 'Beach Tennis', teamSize: 2,
    rulesContractVersion: 2, status: 'active', fmt2: currentFormat.cfg, phases: currentFormat.phases,
    currentPhaseIndex: 0, _phaseMaterialized: 0,
    matches: [{ id: 'resultado-publicado', phaseIndex: 0, winner: 'A' }] };
  const phaseZeroBefore = structuredClone(configTournament.phases[0]);
  const oldFutureHash = require('node:crypto').createHash('sha256')
    .update(JSON.stringify(configTournament.fmt2)).digest('hex');
  configDrawWindow.FORMAT2 = FORMAT2;
  const futureChoice = structuredClone(configTournament.fmt2);
  futureChoice.classifScope = 'overall';
  futureChoice.classificados = 4;
  futureChoice.eliminatoria.linhas = 3;
  futureChoice.eliminatoria.nomes = ['Céu', 'Mar', 'Terra'];
  futureChoice.eliminatoria.politicaDaChave = 'bye';
  const futureCompiled = FORMAT2.compileToPhases(futureChoice, { sport: 'Beach Tennis' });
  const resultFuture = await configHandler({ auth: { uid: 'owner' }, data: { tournamentId: 'tour_test',
    patch: { fmt2: futureChoice, phases: futureCompiled.phases,
      gruposClassified: futureCompiled.topLevel.gruposClassified,
      politicaDaChave: futureCompiled.topLevel.politicaDaChave } } });
  assert.equal(resultFuture.ok, true, 'ficha aceita reconfigurar fase futura ainda sem jogos');
  assert.equal(configTournament.phases[1].mapping.length, 3);
  assert.equal(configTournament.gruposClassified, 4);
  assert.equal(configTournament.politicaDaChave, 'bye');
  assert.equal(configTournament.fmt2.classifScope, 'overall');
  assert.equal(configTournament.phases[1].source.scope, 'overall', 'escopo altera apenas a origem da fase futura');
  assert.deepEqual(configTournament.phases[0], phaseZeroBefore, 'fase atual sorteada não é recompilada');
  assert.equal(configTournament.matches[0].winner, 'A', 'jogo da fase corrente permanece intacto');
  assert.equal(configTournament.futureConfigRevisionsV2.length, 1, 'revisão futura guarda identidade e hashes');
  assert.equal(configTournament.futureConfigRevisionsV2[0].previousHash, oldFutureHash);
  assert.equal(configTournament.futureConfigRevisionsV2[0].nextHash,
    require('node:crypto').createHash('sha256').update(JSON.stringify(configTournament.fmt2)).digest('hex'));
  configTournament.currentPhaseIndex = 1;
  const laterChoice = structuredClone(configTournament.fmt2);
  laterChoice.eliminatoria.linhas = 4;
  await assert.rejects(configHandler({ auth: { uid: 'owner' }, data: { tournamentId: 'tour_test',
    patch: { fmt2: laterChoice } } }), { code: 'failed-precondition' });
  const perRound = FORMAT2.defaultConfig('Beach Tennis');
  perRound.disputa = 'dupla'; perRound.parceria = 'super_eight';
  perRound.grupos = 1; perRound.rodadas.n = 7; perRound.superEightDrawMode = 'rounds';
  const planned = FORMAT2.compileToPhases(perRound, { sport:'Beach Tennis' });
  configTournament = { id:'tour_test', creatorUid:'owner', sport:'Beach Tennis',
    teamSize:2, rulesContractVersion:2, status:'active', fmt2:planned.cfg,
    phases:planned.phases, superEight:true, superEightDrawMode:'rounds',
    currentPhaseIndex:0, matches:[{ id:'r1', winner:'A' }], rounds:[{ round:1 }],
    rankingPrimary:'games_diff', tiebreakers:['wins'] };
  const reduce = structuredClone(configTournament.fmt2); reduce.rodadas.n = 6;
  const reducedPhase = FORMAT2.compileToPhases(reduce, { sport:'Beach Tennis' }).phases;
  assert.equal(reducedPhase[0].rounds, 6, 'compilador preserva seis rodadas por sorteio');
  const savedRounds = await configHandler({ auth:{ uid:'owner' }, data:{
    tournamentId:'tour_test', patch:{ fmt2:reduce, phases:reducedPhase } } });
  assert.equal(savedRounds.ok, true, 'sorteio por rodada aceita reduzir apenas rodadas futuras');
  assert.equal(configTournament.phases[0].rounds, 6);
  assert.equal(configTournament.rounds.length, 1, 'rodada publicada permanece');
  // Torneios legados podem guardar a rodada apenas nos jogos, sem t.rounds.
  configTournament.rounds = [];
  configTournament.matches = [{ id:'r3-legado', phaseIndex:0, round:3, winner:'A' }];
  const legacyBelowPublished = structuredClone(configTournament.fmt2);
  legacyBelowPublished.rodadas.n = 2;
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{
    tournamentId:'tour_test', patch:{ fmt2:legacyBelowPublished } } }),
  { code:'failed-precondition' }, 'jogos legados da terceira rodada impedem reduzir para duas');
  configTournament.matches = [{ id:'r1', winner:'A' }];
  configTournament.rounds = [{ round:1 }];
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{
    tournamentId:'tour_test', patch:{ rankingPrimary:'wins' } } }),
  error => error.code === 'failed-precondition' && /Pontuação e desempates/.test(error.message));
  const belowDrawn = structuredClone(configTournament.fmt2); belowDrawn.rodadas.n = 0;
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{
    tournamentId:'tour_test', patch:{ fmt2:belowDrawn } } }), { code:'failed-precondition' });
  const single = structuredClone(configTournament.fmt2);
  single.rodadas.n = 7; configTournament.fmt2 = single;
  configTournament.phases[0].rounds = 7;
  configTournament.superEightDrawMode = 'single';
  const attempt = structuredClone(single); attempt.rodadas.n = 6;
  await assert.rejects(configHandler({ auth:{ uid:'owner' }, data:{
    tournamentId:'tour_test', patch:{ fmt2:attempt } } }), { code:'failed-precondition' });
  console.log('✓ intenção nova rejeita valor e contêiner inválidos nas duas portas de escrita');
})().catch(error => { console.error(error); process.exitCode = 1; });
