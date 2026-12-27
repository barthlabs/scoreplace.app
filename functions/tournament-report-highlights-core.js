'use strict';
// Candidatos editoriais. A publicação depende de revisão humana.
function selectHighlights(result, options = {}) {
  if (!result || typeof result !== 'object' || !result.report || !Array.isArray(result.errors))
    throw new TypeError('Relatório e erros obrigatórios');
  if (!options || typeof options !== 'object') throw new TypeError('Opções inválidas');
  const limit = (v, fallback) => {
    if (v === undefined) return fallback;
    if (!Number.isSafeInteger(v) || v <= 0) throw new TypeError('Limite inválido');
    return v;
  };
  const minUnique = limit(options.minUnique, 20), minSessions = limit(options.minSessions, 30);
  const items = [];
  const finish = () => Object.freeze({items:Object.freeze(items), errors:Object.freeze([...result.errors])});
  if (result.errors.length) return finish();
  const r = result.report;
  const count = v => {
    if (v == null) return null;
    if (!Number.isSafeInteger(v) || v < 0) throw new TypeError('Contador inválido');
    return v;
  };
  const add = (metric, value, unit, minimum = 1) => {
    if (value != null && value >= minimum) items.push(Object.freeze({metric,value,unit}));
  };
  add('participants', count(r.participants), 'participantes');
  add('completedMatches', count(r.completedMatches), 'jogos');
  if (r.durationMs != null && (typeof r.durationMs !== 'number' || !Number.isFinite(r.durationMs) || r.durationMs < 0))
    throw new TypeError('Duração inválida');
  add('duration', r.version===1 || r.version===2 || r.durationMs==null ? null : Math.floor(r.durationMs / 60000), 'minutos');
  if (r.titleWinnerCounts != null && !Array.isArray(r.titleWinnerCounts)) throw new TypeError('Títulos inválidos');
  add('titles', r.titleWinnerCounts == null ? null : r.titleWinnerCounts.length, 'títulos');
  add('uniqueSpectators', count(r.spectators?.uniqueCount), 'espectadores únicos', minUnique);
  add('viewingSessions', count(r.spectators?.sessions), 'sessões', minSessions);
  return finish();
}
module.exports = {selectHighlights};
