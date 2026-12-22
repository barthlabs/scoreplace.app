'use strict';
/* Agenda parcial de grupos: a opção "N jogos por unidade" não pode inventar
 * BYE, repetir par nem concentrar jogos em parte do grupo.
 * node tests/partial-group-schedule.test.js */
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const E = require('../js/views/phases-engine.js');
let pass = 0, fail = 0;
function ok(condition, message) { if (condition) pass++; else { fail++; console.error('  ✗ ' + message); } }

function extractFunction(source, marker) {
  const start = source.indexOf(marker);
  if (start < 0) throw new Error('função não encontrada: ' + marker);
  const open = source.indexOf('{', start);
  let depth = 0, end = -1;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  if (end < 0) throw new Error('função sem fechamento: ' + marker);
  return source.slice(start, end);
}
const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'phases-engine.js'), 'utf8');
const partialGroupSchedule = new Function('roundRobinSchedule',
  extractFunction(source, 'function _partialGroupSchedule') + '; return _partialGroupSchedule;'
)(E.roundRobinSchedule);

function players(n) { return Array.from({ length: n }, (_, i) => ({ uid: 'u' + (i + 1), displayName: 'P' + (i + 1) })); }
function inspect(n, wanted) {
  const list = players(n);
  const schedule = partialGroupSchedule(list, wanted, 'structured', p => p.uid);
  const degree = Object.fromEntries(list.map(p => [p.uid, 0]));
  const pairs = new Set();
  schedule.forEach(round => (round.pairs || []).forEach(pair => {
    const a = pair.a && pair.a.uid, b = pair.b && pair.b.uid;
    ok(!!a && !!b && a !== b, n + '×' + wanted + ': par real, sem BYE');
    const key = [a, b].sort().join('|');
    ok(!pairs.has(key), n + '×' + wanted + ': não repete ' + key);
    pairs.add(key); degree[a]++; degree[b]++;
  }));
  return { schedule, degree, pairs };
}

let x = inspect(5, 2);
ok(x.pairs.size === 5, '5 unidades × 2 jogos gera exatamente 5 confrontos');
ok(Object.values(x.degree).every(d => d === 2), '5 unidades × 2 jogos dá grau 2 a cada unidade');

x = inspect(7, 3);
ok(x.pairs.size === 10, '7 unidades × 3 jogos (grau total ímpar) gera o máximo equilibrado de 10 confrontos');
ok(Math.max(...Object.values(x.degree)) === 3 && Math.min(...Object.values(x.degree)) === 2,
  '7 unidades × 3 jogos distribui grau 2/3, sem diferença maior que 1');

x = inspect(6, 3);
ok(x.pairs.size === 9, '6 unidades × 3 jogos gera 9 confrontos');
ok(Object.values(x.degree).every(d => d === 3), '6 unidades × 3 jogos dá grau 3 a cada unidade');

// A mesma agenda alimenta a Fase 0 e as fases posteriores. Exercitar o gerador
// real, inclusive ida e volta, evita aprovar apenas a função auxiliar.
for (let n = 2; n <= 64; n++) {
  for (let wanted = 1; wanted < n; wanted++) {
    const list = players(n);
    const cfg = { gruposCount: 1, turnos: 'ida_volta', classification: { schedule: { gamesPerUnit: wanted, mode: 'structured' } } };
    const generated = E.genGroupsFromPool(list, cfg, 'matrix-' + n + '-' + wanted);
    const ida = generated.matches.filter(m => m.label.startsWith('Ida'));
    const volta = generated.matches.filter(m => m.label.startsWith('Volta'));
    const expected = Math.floor(n * wanted / 2);
    ok(ida.length === expected, n + '×' + wanted + ': ida contém o máximo matemático de confrontos');
    ok(volta.length === expected, n + '×' + wanted + ': volta espelha a ida sem perder confronto');
    ok(Math.max(...ida.map(m => m.round)) < Math.min(...volta.map(m => m.round)),
      n + '×' + wanted + ': toda rodada da volta ocorre depois da ida');
    const seen = new Set();
    const degree = Object.fromEntries(list.map(p => [p.uid, 0]));
    const occupied = new Set();
    ida.forEach(m => {
      const key = [m.p1Uid, m.p2Uid].sort().join('|');
      ok(!seen.has(key), n + '×' + wanted + ': confronto da ida não se repete');
      seen.add(key);
      degree[m.p1Uid]++;
      degree[m.p2Uid]++;
      for (const uid of [m.p1Uid, m.p2Uid]) {
        const slot = m.round + '|' + uid;
        ok(!occupied.has(slot), n + '×' + wanted + ': ninguém joga duas vezes na mesma rodada');
        occupied.add(slot);
      }
      ok(volta.some(v => v.p1Uid === m.p2Uid && v.p2Uid === m.p1Uid),
        n + '×' + wanted + ': volta inverte os mesmos lados');
    });
    const degrees = Object.values(degree);
    ok(Math.max(...degrees) === wanted && Math.min(...degrees) >= wanted - 1,
      n + '×' + wanted + ': rodadas por unidade equilibradas sem vagas artificiais');
  }
}

// A formação escolhida pelo organizador é aplicada ao elenco efetivo de cada
// categoria no sorteio: 32 inscritos podem virar quatro grupos de oito, e o
// critério por tamanho distribui sobras sem perder inscritos.
for (const [formation, poolSize, expected] of [
  [{ mode: 'count', value: 4 }, 32, [8, 8, 8, 8]],
  [{ mode: 'size', value: 8 }, 32, [8, 8, 8, 8]],
  [{ mode: 'size', value: 8 }, 31, [7, 8, 8, 8]],
  [{ mode: 'count', value: 2 }, 16, [8, 8]]
]) {
  const generated = E.genGroupsFromPool(players(poolSize), {
    gruposCount: 4,
    groupFormation: formation,
    classification: { structure: 'groups' }
  }, 'group-formation-' + poolSize + '-' + formation.mode);
  assert.deepEqual(generated.groups.map(group => group.players.length), expected,
    `${poolSize} unidades com ${formation.mode}=${formation.value} forma grupos equilibrados`);
  assert.equal(generated.groups.reduce((sum, group) => sum + group.players.length, 0), poolSize,
    'formação explícita inclui todo o elenco');
}
assert.throws(() => E.genGroupsFromPool(players(3), {
  groupFormation: { mode: 'count', value: 2 }
}, 'invalid-group-formation'), /menos de duas unidades/,
'formação inválida não cria grupos com uma única unidade');

// A prévia do editor deve contar as mesmas partidas que o gerador cria. Em
// particular, 8 duplas × 3 confrontos = 12 jogos na ida e 24 com volta.
const uiSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'format2-ui.js'), 'utf8');
const estimateLine = new Function('_groupInfo', '_minPartidaForm', '_scoringInicial', '_elimEffScoring', 'document',
  extractFunction(uiSource, 'function _estimateLine') + '; return _estimateLine;'
)(cfg => ({ people: 16, units: 8, ng: cfg.grupos, base: 8 / cfg.grupos, rem: 0, isDupla: true, t: { courtCount: 1 },
  assessment: { matches: cfg.grupos === 1 ? (cfg.rodadas.turnos === 'ida_volta' ? 24 : 12) : 12 } }),
  () => 20, () => null, () => null, { getElementById: () => null });
const baseCfg = { grupos: 1, disputa: 'dupla', classificationSchedule: { gamesPerUnit: 3 }, eliminatoria: { ativa: false } };
ok(estimateLine({ ...baseCfg, rodadas: { turnos: 'ida' } }).includes('(12 jogos'),
  'prévia: 8 duplas × 3 jogos = 12 confrontos');
ok(estimateLine({ ...baseCfg, rodadas: { turnos: 'ida_volta' } }).includes('(24 jogos'),
  'prévia: ida e volta dobram os confrontos e a duração');
ok(estimateLine({ ...baseCfg, grupos: 2, rodadas: { turnos: 'ida_volta' } }).includes('(12 jogos'),
  'prévia: dois grupos não dobram, conforme a fase compilada');
const individualEightEstimate = new Function('_groupInfo', '_minPartidaForm', '_scoringInicial', '_elimEffScoring', 'document',
  extractFunction(uiSource, 'function _estimateLine') + '; return _estimateLine;'
)(cfg => ({ people: cfg.people, units: Math.floor(cfg.people / 2), ng: 1, isDupla: true,
  t: { courtCount: 1 }, assessment: { matches: 6 } }), () => 20, () => null,
  () => null, { getElementById: () => null });
ok(individualEightEstimate({ people: 8, parceria: 'super_eight', eliminatoria: { ativa: false } }).includes('(14 jogos'),
  'prévia: Super 8 individual mostra os 14 jogos do ciclo real');
ok(individualEightEstimate({ people: 7, parceria: 'super_eight', eliminatoria: { ativa: false } }).includes('7/8 inscritos'),
  'prévia: Super 8 individual mostra capacidade e vagas restantes sem anunciar jogos impossíveis');

// O compilador é a fronteira que decide se o pedido de volta chega ao gerador.
// Testar só genGroupsFromPool com turnos forçados aprovaria uma configuração
// que o editor não salva para múltiplos grupos.
const vm = require('vm');
const sandbox = { console };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'sport-rules.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'domain', 'team-competition.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'format2.js'), 'utf8'), sandbox);
const warning = new Function('window', '_groupInfo',
  extractFunction(uiSource, 'function _groupScheduleWarning') + '; return _groupScheduleWarning;'
)({ _t: (key, vars) => key + ' ' + JSON.stringify(vars) },
  cfg => ({ isDupla: true, assessment: sandbox.FORMAT2.assessGroupSchedule(
    cfg.units, cfg.grupos, cfg.classificationSchedule, false, false) }));
ok(warning({ units: 7, grupos: 1, classificationSchedule: { gamesPerUnit: 3 } }).includes('format2.scheduleUnequal'),
  'editor avisa quando a paridade impede três jogos para todas as duplas');
ok(warning({ units: 8, grupos: 1, classificationSchedule: { gamesPerUnit: 3 } }) === '',
  'editor não alerta falsamente no cenário 8 duplas × 3 jogos');
ok(warning({ units: 3, grupos: 1, classificationSchedule: { gamesPerUnit: 4 } }).includes('format2.scheduleLimited'),
  'editor avisa quando o grupo limita o número pedido');
const groupInfo = new Function('window', 'S', '_peopleCount',
  extractFunction(uiSource, 'function _groupInfo') + '; return _groupInfo;'
)({ FORMAT2: sandbox.FORMAT2 }, { t: { gruposEqualOnly: true } }, () => 13);
const equalPreview = groupInfo({ disputa: 'individual', grupos: 3, classificationSchedule: { gamesPerUnit: 2 } });
ok(equalPreview.assessment.waitlist === 1 && equalPreview.assessment.placed === 12,
  'editor lê grupos iguais do documento real e não conta suplente como jogador da agenda');
const prepSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'tournaments-draw-prep.js'), 'utf8');
let drawCalls = 0, confirmCalls = 0, confirmProceed, confirmDetail = '';
const drawWindow = {
  FORMAT2: sandbox.FORMAT2,
  _findTournamentById: () => ({ fmt2: { classificationSchedule: { gamesPerUnit: 3 }, rodadas: { turnos: 'ida_volta' } }, gruposCount: 1 }),
  _diagnoseAll: () => ({ effectiveTeams: 7, isTeam: true }),
  _setDrawDecision: () => { drawCalls++; },
  generateDrawFunction: () => { drawCalls++; }
};
new Function('window', 'showConfirmDialog', '_t',
  extractFunction(prepSource, 'window._grupos_f2Direct = function(tId)') + ';'
)(drawWindow, (title, detail, proceed) => { confirmCalls++; confirmDetail = detail; confirmProceed = proceed; },
  (key, vars) => key + ' ' + JSON.stringify(vars || {}));
ok(drawWindow._grupos_f2Direct('t1') === true && confirmCalls === 1 && drawCalls === 0,
  'pré-sorteio avisa antes de fechar inscrições ou gerar confrontos desiguais');
ok(confirmDetail.includes('"min":4') && confirmDetail.includes('"max":6'),
  'pré-sorteio lê ida/volta do fmt2 e avisa 4–6 jogos reais, não 2–3');
confirmProceed();
ok(drawCalls === 2, 'pré-sorteio só avança após confirmação do organizador');
// A prévia usa o mesmo número de partidas, limites e paridade do sorteio real,
// inclusive nos grupos desiguais e na opção de grupos estritamente iguais.
for (const n of [0, 1, 2, 3, 5, 7, 8, 17, 23, 64]) {
  for (const groups of [1, 2, 3, 5]) {
    for (const equalOnly of [false, true]) {
      for (const wanted of [1, 2, 3, 7]) {
        const cfg = { gruposCount: groups, gruposEqualOnly: equalOnly,
          classification: { schedule: { gamesPerUnit: wanted, mode: 'structured' } } };
        const preview = sandbox.FORMAT2.assessGroupSchedule(n, groups, cfg.classification.schedule, equalOnly, false);
        const actual = E.genGroupsFromPool(players(n), cfg, 'preview-' + n + '-' + groups);
        ok(preview.matches === actual.matches.length,
          `prévia ${n}/${groups}/${equalOnly}/${wanted}: ${preview.matches} = ${actual.matches.length} jogos`);
        ok(preview.groups === (actual.groups.length || 1),
          `prévia ${n}/${groups}/${equalOnly}/${wanted}: grupos efetivos`);
        if (n >= 2 && !equalOnly && groups === 1) {
          const degree = Object.fromEntries(players(n).map(p => [p.uid, 0]));
          actual.matches.forEach(m => { degree[m.p1Uid]++; degree[m.p2Uid]++; });
          ok(preview.minGames === Math.min(...Object.values(degree)) && preview.maxGames === Math.max(...Object.values(degree)),
            `prévia ${n}/${wanted}: extremos reais por unidade`);
        }
      }
    }
  }
}
for (const ng of [1, 2]) {
  const cfg = sandbox.FORMAT2.normalize({ ...baseCfg, grupos: ng, rodadas: { modo: 'todos', turnos: 'ida_volta' } }, 'Beach Tennis');
  const compiled = sandbox.FORMAT2.compileToPhases(cfg, { sport: 'Beach Tennis' });
  const phase = compiled.phases[0];
  ok(phase.turnos === (ng === 1 ? 'ida_volta' : 'ida'),
    ng + ' grupo(s): compilador propaga somente os turnos materializáveis');
  const matches = E.genGroupsFromPool(players(8), phase, 'compiled-' + ng).matches;
  ok(matches.length === (ng === 1 ? 24 : 12),
    ng + ' grupo(s): gerador consome a fase compilada com a mesma contagem da prévia');
}

// Turno efetivo é um contrato único para a grade, resumo e motor. A configuração
// antiga de volta em múltiplos grupos não pode dobrar jogos ao ser reaberta.
const teamIntent = { disputa: 'dupla', parceria: 'fixa', classifAtiva: true, grupos: 1,
  rodadas: { modo: 'todos', turnos: 'ida_volta' }, eliminatoria: { ativa: false },
  teamCompetition: { enabled: true, teamCount: 8, schedule: { enabled: true, teamsPerGroup: 8,
    pairsPerTeamByCategory: { 'Fem Light': 2 } } } };
const teamCfg = sandbox.FORMAT2.normalize(teamIntent, 'Beach Tennis');
const turns = sandbox.FORMAT2.resolveTurnos(teamCfg);
ok(turns.groups === 2 && turns.turnos === 'ida' && turns.ligaTurnos === 1,
  'grade técnica de 2 grupos neutraliza ida/volta residual sem alterar jogos');
ok(teamCfg.rodadas.turnos === 'ida', 'normalize descarta volta invisível em múltiplos grupos');
const teamCompiled = sandbox.FORMAT2.compileToPhases(teamIntent, { sport: 'Beach Tennis' });
ok(teamCompiled.topLevel.gruposCount === 2 && teamCompiled.phases[0].turnos === 'ida' && teamCompiled.phases[0]._doubleRR === false,
  'topo e fase compilada concordam sobre os 2 grupos e somente ida');
ok(sandbox.FORMAT2.summary(teamCfg).includes('2 grupos') && !sandbox.FORMAT2.summary(teamCfg).includes('Pontos Corridos'),
  'resumo não promete tabela única numa grade técnica de 2 grupos');
const teamPreview = new Function('window', 'S', '_peopleCount',
  extractFunction(uiSource, 'function _groupInfo') + '; return _groupInfo;'
)({ FORMAT2: sandbox.FORMAT2, _diagnoseAll: () => ({ effectiveTeams: 16 }) }, { t: { gruposEqualOnly: false } }, () => 32)(teamCfg);
ok(teamPreview.units === 16 && teamPreview.ng === 2 && teamPreview.assessment.matches === 56,
  'editor usa 16 duplas efetivas e 2 grupos técnicos sem inventar volta');
const emptyTeamPreview = new Function('window', 'S', '_peopleCount',
  extractFunction(uiSource, 'function _groupInfo') + '; return _groupInfo;'
)({ FORMAT2: sandbox.FORMAT2, _diagnoseAll: () => ({ effectiveTeams: 0 }) }, { t: { gruposEqualOnly: false } }, () => 32)(teamCfg);
ok(emptyTeamPreview.units === 0 && emptyTeamPreview.assessment.known === false,
  'editor não inventa jogos se há times cadastrados mas nenhuma dupla inscrita');
const commonPreview = new Function('window', 'S', '_peopleCount',
  extractFunction(uiSource, 'function _groupInfo') + '; return _groupInfo;'
)({ FORMAT2: sandbox.FORMAT2, _diagnoseAll: () => ({ effectiveTeams: 99 }) }, { t: {} }, () => 3)(
  sandbox.FORMAT2.normalize({ disputa: 'dupla', grupos: 1, rodadas: { modo: 'todos' } }, 'Beach Tennis'));
ok(commonPreview.units === 1, 'torneio comum com inscrição incompleta mantém contagem original de duplas');

const singleTeamIntent = { ...teamIntent, teamCompetition: { ...teamIntent.teamCompetition,
  schedule: { ...teamIntent.teamCompetition.schedule, pairsPerTeamByCategory: { 'Fem Light': 1 } } } };
const singleTeamCfg = sandbox.FORMAT2.normalize(singleTeamIntent, 'Beach Tennis');
ok(sandbox.FORMAT2.resolveTurnos(singleTeamCfg).turnos === 'ida_volta',
  'tabela única com times preserva a volta configurada');
const individual = sandbox.FORMAT2.normalize({ ...teamIntent, disputa: 'individual' }, 'Tênis');
ok(individual.teamCompetition.enabled === false && individual.rodadas.turnos === 'ida_volta',
  'individual desliga competição por times antes de resolver turnos');
ok(sandbox.FORMAT2.compileToPhases(individual, { sport: 'Tênis' }).phases[0]._doubleRR === true,
  'individual em tabela única mantém volta no motor');

const conflictBase = { gruposCount: 1 };
ok(E.genGroupsFromPool(players(4), { ...conflictBase, turnos: 'ida', _doubleRR: true }, 'explicit-ida').matches.length === 6,
  'turnos=ida explícito vence _doubleRR legado');
ok(E.genGroupsFromPool(players(4), { ...conflictBase, turnos: 'ida_volta', _doubleRR: false }, 'explicit-volta').matches.length === 12,
  'turnos=ida_volta explícito vence _doubleRR falso');
ok(E.genGroupsFromPool(players(4), { ...conflictBase, _doubleRR: true }, 'legacy-volta').matches.length === 12,
  '_doubleRR permanece fallback para fase sem turnos');
const legacyGroupPhase = { gruposCount: 2, turnos: 'ida', _doubleRR: true };
ok(E.genGroupsFromPool(players(16), legacyGroupPhase, 'legacy-two-groups').matches.length === 56,
  'fase legada de 2 grupos normalizada pelo adaptador gera 56 jogos de ida');

// Super 8 de duplas é a combinação explícita de formação fixa e todos-contra-todos;
// o nome só aparece quando cada grupo tem exatamente oito duplas e uma ida.
const superPairsCfg = sandbox.FORMAT2.normalize({ disputa: 'dupla', parceria: 'fixa',
  formacaoDupla: 'sorteio', classifAtiva: true, grupos: 1,
  rodadas: { modo: 'todos', turnos: 'ida' }, eliminatoria: { ativa: false } }, 'Beach Tennis');
ok(sandbox.FORMAT2.superEightVariant(superPairsCfg, 8) === 'pairs',
  'oito duplas sorteadas e fixas em turno único são Super 8 de duplas');
ok(sandbox.FORMAT2.superEightVariant({ ...superPairsCfg, formacaoDupla: 'manual' }, 8) === 'pairs',
  'oito duplas montadas e fixas seguem a mesma regra');
ok(sandbox.FORMAT2.superEightVariant(superPairsCfg, 7) === null &&
  sandbox.FORMAT2.superEightVariant({ ...superPairsCfg, classificationSchedule: { gamesPerUnit: 6 } }, 8) === null &&
  sandbox.FORMAT2.superEightVariant({ ...superPairsCfg, rodadas: { modo: 'todos', turnos: 'ida_volta' } }, 8) === null,
  'grupos menores, agenda curta e ida/volta não recebem o rótulo Super 8');
const fixedPairs = Array.from({ length: 8 }, (_, i) => ({
  displayName: 'Dupla ' + i, name: 'Dupla ' + i, fixedPair: true,
  participants: [{ name: 'A' + i, uid: 'a' + i }, { name: 'B' + i, uid: 'b' + i }]
}));
const eightDraw = E.genGroupsFromPool(fixedPairs,
  sandbox.FORMAT2.compileToPhases(superPairsCfg, { sport: 'Beach Tennis' }).phases[0], 'super8-pairs');
const eightEdges = eightDraw.matches.map(m => [m.p1, m.p2].sort().join('|'));
const eightRounds = new Set(eightDraw.matches.map(m => m.round));
ok(eightDraw.matches.length === 28 && new Set(eightEdges).size === 28 && eightRounds.size === 7,
  'gerador real cria 28 confrontos únicos em sete rodadas para as oito duplas');
ok(fixedPairs.every(pair => eightDraw.matches.filter(m => m.p1 === pair.name || m.p2 === pair.name).length === 7),
  'cada dupla disputa exatamente sete jogos');

console.log(fail ? `❌ partial-group-schedule: ${pass} ok, ${fail} falharam` : `✅ partial-group-schedule: ${pass} verificações`);
process.exit(fail ? 1 : 0);
