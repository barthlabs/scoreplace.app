'use strict';
// O painel de resolução de potência oferece estas quatro opções.
const OPTIONS = require('./vendor/phase-advance-options');
function apply(t, echoes, decision, ErrorType) {
  const fail = message => { throw new ErrorType('failed-precondition', message); };
  const current = Number(t.currentPhaseIndex || 0), next = current + 1;
  const phases = Array.isArray(t.phases) ? t.phases : [];
  if (echoes.length > phases.length) fail('A configuração de fases mudou. Reabra o torneio.');
  echoes.forEach((echo, i) => {
    if (!echo || !phases[i]) return;
    const rounds = echo.classificationRounds ?? echo.swissRounds;
    const saved = phases[i].rounds ?? phases[i].swissRounds;
    if (rounds !== undefined && rounds !== null && rounds !== saved)
      fail('As rodadas mudaram. Reabra o torneio antes de avançar.');
    if (i === next && !decision && echo.bracketResolution != null &&
        phases[i].bracketResolution != null && echo.bracketResolution !== phases[i].bracketResolution)
      fail('A resolução mudou. Reabra o torneio antes de avançar.');
  });
  // Clientes antigos enviam a escolha no eco da próxima fase.
  const legacy = !decision && echoes[next] && phases[next] &&
    phases[next].bracketResolution == null ? echoes[next].bracketResolution : null;
  if (!decision && legacy == null) return;
  const choice = decision || { from:current, to:next, option:legacy };
  if (choice.from !== current || choice.to !== next || !phases[next] ||
      !['classification','elimination'].includes(phases[next].kind) ||
      phases[next].startedAt || phases[next].materializedAt ||
      (t.phaseRounds || []).some((p,i) => i >= next && p && (p.rounds || []).some(r => (r.matches || []).length)) ||
      (t.matches || []).some(m => m && Number(m.phaseIndex || 0) >= next) ||
      Number(t._phaseMaterialized || 0) >= next)
    fail('A fase já foi materializada. Reabra o torneio.');
  if (!OPTIONS.includes(choice.option) || (choice.option === 'bye' &&
      phases[next].kind === 'elimination' && phases[next].elimination?.bracketType === 'double'))
    fail('Resolução da próxima fase inválida.');
  if (phases[next].bracketResolution != null && phases[next].bracketResolution !== choice.option)
    fail('A resolução mudou. Reabra o torneio antes de avançar.');
  phases[next].bracketResolution = choice.option;
}
module.exports = { OPTIONS, apply };
