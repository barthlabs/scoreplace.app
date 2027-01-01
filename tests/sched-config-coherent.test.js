/* AGENDAMENTO COERENTE — o painel nunca promete o que o sistema não faz.
 * node tests/sched-config-coherent.test.js
 *
 * REGRA DO DONO (17/jul), literal: "repetir vazio, mas com 2 rodadas, não é rodada única. se
 * repetir vazio é rodada única então precisa mudar isso na configuração de forma que o usuário
 * veja. clicou para esvaziar o repetir, transforma as rodadas em 1. mudou o número de rodadas,
 * calcula e mostra o repetir. isso para que o usuário entenda o que vai acontecer. NÃO PODE O
 * PAINEL DIZER 2 RODADAS E O SISTEMA FAZER APENAS UMA EM CLARA CONTRADIÇÃO."
 *
 * BUG REAL (staging "Ranking Paineiras", tour_1783113349754): salvo com `rodadas.n = 2` e
 * `drawIntervalDays = null`. Intervalo vazio = sorteio ÚNICO pra math do servidor
 * (`_owedDrawSlotMs`: `noRepeat → já disparou → null`), então:
 *   • a rodada 2 NUNCA sortearia (sem 2º slot ⇒ `nextDrawAt` nem existia no doc), e
 *   • o relógio caía em "Fim do torneio" — enquanto o painel dizia "2 rodadas".
 * O `_f2SchedInterval` vazio "mantinha as rodadas" e o `_f2Rn` podia deixar o intervalo null:
 * a contradição era criável em 2 cliques e invisível pro usuário.
 *
 * INVARIANTE TRAVADA AQUI: n > 1  ⇒  drawIntervalDays >= 1  (sempre, e visível no painel).
 * Ver project_liga_countdown_states_canonical, project_liga_planned_rounds_strict_boundary.
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const H = require('./render-harness');
const W = H.window;

let pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } }

// format2 + format2-ui no MESMO contexto do harness (os handlers mexem em S.cfg; o refresh do
// DOM é guardado por `if (el)`, então roda com os stubs — é comportamento REAL, não mock).
['format2.js', 'format2-ui.js'].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'views', f), 'utf8'), H.sandbox || W, { filename: f });
});

console.log('\n== Agendamento: painel e sistema sempre coerentes ==');
ok(typeof W._f2MountInForm === 'function', 'format2-ui carregou (_f2MountInForm)');
ok(typeof W.FORMAT2 === 'object', 'format2 carregou (FORMAT2)');

function mount(over) {
  const cfg = W.FORMAT2.defaultConfig('Beach Tennis');
  cfg.rodadas = Object.assign({}, cfg.rodadas, {
    modo: 'fixo', n: 3, drawFirstDate: '2026-08-01', drawFirstTime: '19:00',
    drawIntervalDays: 2, drawManual: false,
  }, over || {});
  W._f2MountInForm({ innerHTML: '' }, 'Beach Tennis', cfg, { id: 't1', endDate: '2026-08-20T23:00' });
  return function () { const c = W._f2GetConfig(); return { n: c.rodadas.n, iv: c.rodadas.drawIntervalDays }; };
}
const coerente = function (s) { return !(s.n > 1 && !(parseInt(s.iv, 10) >= 1)); };

// ── [REGRA-1] esvaziar o "Repetir" (o ✕ "Sem repetição") ⇒ rodadas vira 1 ───────────────
(function () {
  const st = mount();
  ok(st().n === 3 && st().iv === 2, '[setup] começa com 3 rodadas / repetir 2 — got ' + JSON.stringify(st()));
  W._f2SchedInterval('');
  ok(st().n === 3, '[REGRA-1] intervalo posterior não altera rodadas anteriores — got ' + JSON.stringify(st()));
  ok(st().iv === null, '[REGRA-1] intervalo apagado permanece vazio para validação');
})();

// ── [GRUPOS] agenda curta é explícita; N−1 permanece todos-contra-todos ───────
(function () {
  mount({ modo: 'todos' });
  W._f2Grupos(2);
  W._f2GroupSchedule('short');
  let cfg = W._f2GetConfig();
  ok(!!cfg.classificationSchedule && cfg.classificationSchedule.gamesPerUnit >= 1,
    '[GRUPOS] agenda curta grava jogos por unidade, sem depender de competição por times — got ' + JSON.stringify(cfg.classificationSchedule));
  W._f2GroupSchedule(4);
  cfg = W._f2GetConfig();
  ok(cfg.classificationSchedule && cfg.classificationSchedule.gamesPerUnit === 4,
    '[GRUPOS] valor escolhido é preservado no contrato — got ' + JSON.stringify(cfg.classificationSchedule));
  W._f2GroupSchedule(null);
  cfg = W._f2GetConfig();
  ok(!cfg.classificationSchedule,
    '[GRUPOS] todos-contra-todos remove a agenda parcial explícita (legado seguro)');
})();

// A tabela única também é um grupo: agenda curta vale no todos-contra-todos,
// mas não converte uma liga de rodadas sucessivas em outra coisa.
(function () {
  const cfg = W.FORMAT2.defaultConfig('Beach Tennis');
  cfg.parceria = 'fixa'; cfg.formacaoDupla = 'sorteio';
  cfg.rodadas = Object.assign({}, cfg.rodadas, { modo: 'todos', turnos: 'ida_volta' });
  W._f2MountInForm({ innerHTML: '' }, 'Beach Tennis', cfg, { id: 't1', endDate: '2026-08-20T23:00' });
  W._f2GroupSchedule('short');
  const out = W._f2GetConfig();
  ok(out.grupos === 1 && out.rodadas.modo === 'todos' && !!out.classificationSchedule,
    '[TABELA ÚNICA] agenda curta existe dentro do grupo único — got ' + JSON.stringify(out));
  ok(out.rodadas.turnos === 'ida',
    '[TABELA ÚNICA] agenda curta não é dobrada por ida/volta residual — got ' + JSON.stringify(out.rodadas));
})();

// ── [CLUSTERS] classificação por rodadas é uma política da fase ──────────────
(function () {
  const cfg = W.FORMAT2.defaultConfig('Beach Tennis');
  cfg.parceria = 'fixa'; cfg.formacaoDupla = 'sorteio';
  cfg.rodadas = Object.assign({}, cfg.rodadas, { modo: 'fixo', n: 3 });
  W._f2MountInForm({ innerHTML: '' }, 'Beach Tennis', cfg, { id: 't-cluster', endDate: '2026-08-20T23:00' });
  W._f2ClusterSize(6);
  let out = W._f2GetConfig();
  ok(out.classificationPairing && out.classificationPairing.clusterSize === 6,
    '[CLUSTERS] tamanho é configuração explícita da fase — got ' + JSON.stringify(out.classificationPairing));
  const compiled = W.FORMAT2.compileToPhases(out, { sport: 'Beach Tennis' });
  const pairing = compiled.phases[0] && compiled.phases[0].classification && compiled.phases[0].classification.pairing;
  ok(pairing && pairing.strategy === 'ranking_clusters' && pairing.entryMode === 'fixed' && pairing.clusterSize === 6 && pairing.rematchPolicy === 'exhaust_cluster_before_repeat',
    '[CLUSTERS] compilador grava contrato canônico da classificação por rodadas — got ' + JSON.stringify(pairing));
  W._f2ClassificationPairing('free_draw');
  out = W._f2GetConfig();
  ok(out.classificationPairing && out.classificationPairing.strategy === 'free_draw' && out.classificationPairing.rematchPolicy === 'exhaust_cluster_before_repeat',
    '[CLUSTERS] sorteio livre mantém a política de repetição explícita — got ' + JSON.stringify(out.classificationPairing));
})();

// ── [REGRA-2] o campo inferior não altera a repetição já escolhida acima ───────────────
(function () {
  const st = mount({ drawIntervalDays: null, n: 1 });   // parte de "sorteio único"
  W._f2Rn(2);
  ok(st().iv === null, '[REGRA-2] Nº de rodadas não reescreve Repetir acima — got ' + JSON.stringify(st()));
  ok(st().n === 2, '[REGRA-2] número escolhido permanece 2');
  ok(st().iv === null, '[REGRA-2] número anterior não inventa repetição posterior');
})();

// Ranking semanal vem da mesma agenda que o servidor lê.
(function () {
  const cfg = W.FORMAT2.defaultConfig('Beach Tennis');
  Object.assign(cfg, { classifAtiva:true, parceria:'rotation_groups', grupos:2 });
  cfg.eliminatoria.ativa = false;
  cfg.rodadas.modo = 'todos';
  cfg.rodadas.drawFirstDate = '';
  cfg.rodadas.drawIntervalDays = null;
  const box = {innerHTML:''};
  W._f2MountInForm(box,'Beach Tennis',cfg,{id:'ranking-semanal'});
  ok(box.innerHTML.includes('Configurar sorteio recorrente'),'sorteio recorrente pode ser escolhido explicitamente');
  let confirmation;
  W.confirm = function (message) {
    confirmation = message;
    return false;
  };
  W._f2SetRecurringRanking();
  ok(confirmation.includes('recuperar a formação') && W._f2GetConfig().parceria === 'rotation_groups' &&
    W._f2GetConfig().grupos === 2 && W._f2GetConfig().rodadas.modo === 'todos',
    'cancelar a troca mantém a formação de grupos preenchida');
  W.confirm = function () { return true; };
  W._f2SetRecurringRanking();
  delete W.confirm;
  ok(W._f2GetConfig().rodadas.drawIntervalDays === 7,'atalho sugere repetição semanal');
  W._f2SchedDate('2027-01-03');
  W._f2SchedTime('20:00');
  W._f2Rn(52);
  const compiled = W.FORMAT2.compileToPhases(W._f2GetConfig(),{sport:'Beach Tennis'});
  const phase = compiled.phases[0];
  ok(phase.formatCode === 'classification_rounds' && phase.rounds === 52 && phase.drawManual === false &&
    phase.drawFirstDate === '2027-01-03' && phase.drawFirstTime === '20:00' && phase.drawIntervalDays === 7,
    'configuração compila em uma temporada de 52 rodadas automáticas a cada domingo');
  W._f2ReturnToGroups();
  const restored = W._f2GetConfig();
  ok(restored.rodadas.modo === 'todos' && restored.grupos === 2 && restored.parceria === 'rotation_groups',
    'voltar na mesma edição recupera a formação de grupos anterior');
  const reopened = {innerHTML:''};
  W._f2MountInForm(reopened,'Beach Tennis',compiled.cfg,{id:'ranking-semanal',fmt2:compiled.cfg});
  ok(reopened.innerHTML.includes('Todo domingo às 20:00'),'reabrir mostra o dia e horário escolhidos');
  const agenda = require('../functions-autodraw/agenda-core');
  const schedule = agenda.cfgDeAgenda(phase);
  const timezone = 'America/Sao_Paulo';
  const first = Date.parse('2027-01-03T23:00:00Z');
  ok(agenda.slotDevido(schedule,first,timezone) === first &&
    agenda.proximoSlotFuturo(schedule,first,timezone) === first + 7*86400000,
    'o servidor lê o primeiro domingo às 20h e agenda o próximo no mesmo horário');
  W._f2ReturnToGroups();
  ok(W._f2GetConfig().rodadas.modo === 'todos' ,
    'é possível voltar para formação de grupos antes do sorteio');
})();

// Super 8: escolha anterior às rodadas e modo manual sem agendamento persistido.
(function () {
  mount();
  W._f2TeamForm('super_eight');
  W._f2SuperEightDrawMode(true);
  W._f2SchedManual(true);
  let cfg = W._f2GetConfig();
  let saved = W.FORMAT2.compileToPhases(cfg, { sport:'Beach Tennis' });
  ok(cfg.rodadas.n === 7 && saved.topLevel.superEightDrawMode === 'single', 'Super 8 fixa sete rodadas com um sorteio');
  ok(cfg.rodadas.allowSelfDeactivation === false, 'Super 8 mantém os oito atletas ativos durante o ciclo');
  ok(saved.topLevel.drawManual === true && !saved.topLevel.drawFirstDate && saved.phases[0].drawManual === true,
    'Sortear manualmente desativa a agenda persistida');
  W._f2SuperEightDrawMode(false);
  cfg = W._f2GetConfig();
  saved = W.FORMAT2.compileToPhases(cfg, { sport:'Beach Tennis' });
  ok(saved.topLevel.superEightDrawMode === 'rounds' && saved.phases[0].superEightDrawMode === 'rounds',
    'sorteios sucessivos são salvos na fase e no torneio');
})();

// ── [BUG-RANKING] o estado exato do doc real não pode mais ser criado pelo painel ───────
(function () {
  const st = mount({ n: 2, drawIntervalDays: null });   // o que o Ranking tinha salvo
  W._f2Rn(2);                                            // usuário confirma 2 rodadas
  ok(st().n === 2 && st().iv === null, '[BUG-RANKING] configuração incompleta permanece visível para a validação no salvamento — got ' + JSON.stringify(st()));
})();

// ── [INVARIANTE] qualquer sequência de cliques mantém a coerência ───────────────────────
(function () {
  const st = mount();
  const seq = [
    ['_f2SchedInterval', ''], ['_f2Rn', 3], ['_f2SchedInterval', ''], ['_f2Rn', 5],
    ['_f2SchedInterval', '2'], ['_f2Rn', 1], ['_f2Rn', 4], ['_f2SchedInterval', ''],
  ];
  let quebrou = null;
  seq.forEach(function (step) {
    W[step[0]](step[1]);
    if (!coerente(st()) && !quebrou) quebrou = step[0] + '(' + step[1] + ') → ' + JSON.stringify(st());
  });
  ok(st().n >= 1, '[INVARIANTE] rodadas não são reescritas por decisões posteriores — ' + quebrou);
})();

console.log('\n' + (fail === 0 ? '✅' : '❌') + ' sched-config-coherent: ' + pass + ' ok, ' + fail + ' falharam');
process.exit(fail ? 1 : 0);
