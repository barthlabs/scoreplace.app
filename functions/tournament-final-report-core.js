'use strict';
const {collectMatches} = require('./match-roster');
const {selectHighlights} = require('./tournament-report-highlights-core');
const {projectPodiums} = require('./tournament-report-podiums');
const REPORT_VERSION = 4;

// Entrada normalizada. O pódio é a única parte nominal e usa inscrições oficiais.
function buildFinalReport(input = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    errors.push('entrada inválida'); input = {};
  }
  const id = v => typeof v === 'string' && v.trim().length > 0;
  const list = (v, field) => {
    if (v == null) return null;
    if (!Array.isArray(v)) { errors.push(field + ': lista inválida'); return null; }
    return v;
  };
  function unique(v, field) {
    const a = list(v, field);
    if (!a) return null;
    if (!a.every(id)) { errors.push(field + ': ID inválido'); return null; }
    return new Set(a).size;
  }
  function time(v, field) {
    if (v == null) return null;
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(v) ? Date.parse(v) : NaN;
    if (!Number.isFinite(n) || n <= 0 || n > 8640000000000000) { errors.push(field + ': data inválida'); return null; }
    return n;
  }
  const planned = time(input.planned?.start, 'planned.start');
  const start = time(input.actual?.start, 'actual.start');
  const end = time(input.actual?.end, 'actual.end');
  const administrativeClosedAt = time(input.administrativeClosedAt, 'administrativeClosedAt');
  const lastResultAt = time(input.lastResultAt, 'lastResultAt');
  if (start != null && end != null && end < start) errors.push('actual: fim anterior ao início');
  const participants = unique(input.participants, 'participants');
  const matches = list(input.matches, 'matches');
  let completedMatches = null;
  if (matches) {
    const seen = new Map();
    let valid = true;
    for (const m of matches) {
      if (!m || !id(m.id) || typeof m.isBye !== 'boolean' || !id(m.status)) {
        errors.push('matches: fato inválido'); valid = false; continue;
      }
      const signature = JSON.stringify([m.status, m.isBye]);
      if (seen.has(m.id) && seen.get(m.id) !== signature) {
        errors.push('matches: ID com fatos conflitantes'); valid = false;
      }
      seen.set(m.id, signature);
    }
    if (valid) completedMatches = [...seen.values()].filter(s => s === '["completed",false]').length;
  }
  const titles = list(input.titles, 'titles');
  let titleWinnerCounts = null;
  if (titles) {
    const scopes = new Set(), counts = [];
    let valid = true;
    for (const t of titles) {
      if (!t || !id(t.scopeId) || scopes.has(t.scopeId) || !Array.isArray(t.winnerIds) ||
          !t.winnerIds.length || !t.winnerIds.every(id)) {
        errors.push('titles: escopo ou vencedores inválidos'); valid = false; continue;
      }
      scopes.add(t.scopeId); counts.push(new Set(t.winnerIds).size);
    }
    if (valid) titleWinnerCounts = counts;
  }
  let spectators = null;
  if (input.spectators != null) {
    const s = input.spectators;
    const uniqueCount = unique(s.uniqueIds, 'spectators.uniqueIds');
    if (!Number.isSafeInteger(s.sessions) || s.sessions < 0) errors.push('spectators.sessions: inválido');
    else spectators = {uniqueCount, sessions:s.sessions};
  }
  return {
    report:{version:REPORT_VERSION, periodLabel:typeof input.periodLabel === 'string' ? input.periodLabel.slice(0,80) : null, participants, completedMatches, titleWinnerCounts, spectators,
      podiums:Array.isArray(input.podiums) ? input.podiums : [],
      actualStart:start, actualEnd:end, administrativeClosedAt, lastResultAt,
      startSource:start == null ? null : (input.actual?.startSource || 'tournament'),
      durationMs:start != null && end != null && end >= start ? end - start : null,
      delayMs:start != null && planned != null ? Math.max(0, start - planned) : null},
    errors
  };
}
module.exports = {buildFinalReport};

function millis(v) {
  try {
    const n = typeof v === 'number' ? v : v instanceof Date ? v.getTime() :
      v && typeof v.toMillis === 'function' ? v.toMillis() :
      typeof v === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(v) ? Date.parse(v) : NaN;
    return Number.isFinite(n) && n > 0 && n <= 8640000000000000 ? n : null;
  } catch (_) { return null; }
}

module.exports.millis = millis;

// A criação agenda uma entrega. Eventos históricos só podem atualizar relatórios existentes.
function reportWriteAction(previous, eventTournament, currentTournament, hasReport, storedVersion) {
  if (eventTournament?.status !== 'finished' || currentTournament?.status !== 'finished') return 'skip';
  const eventEnd = millis(eventTournament.finishedAt);
  const currentEnd = millis(currentTournament.finishedAt);
  if (eventEnd !== currentEnd) return 'skip';
  if (hasReport) return storedVersion === REPORT_VERSION ? 'update' : 'skip';
  return previous && previous.status !== 'finished' && eventEnd !== null ? 'create' : 'skip';
}
module.exports.reportWriteAction = reportWriteAction;

async function resolveStoredReport(stored, recompute) {
  if (stored?.report?.version === REPORT_VERSION) {
    return {report:stored.report, highlights:stored.highlights};
  }
  const result = await recompute();
  if (stored?.report?.version === 3 && result.report?.version === REPORT_VERSION) {
    return {report:{...stored.report, version:REPORT_VERSION, podiums:result.report.podiums}, highlights:stored.highlights};
  }
  if (result.errors.length === 0) {
    return {report:result.report, highlights:selectHighlights(result).items};
  }
  if (!stored?.report) return null;
  // O coletor antigo pode ter omitido partidas e o primeiro horário. Preserve
  // somente os fatos que não dependem dessa contagem quando ela for inconclusiva.
  const report = {...stored.report};
  for (const key of ['completedMatches','actualStart','actualEnd','startSource','durationMs','delayMs']) delete report[key];
  return {report, highlights:selectHighlights({report, errors:[]}).items};
}
module.exports.resolveStoredReport = resolveStoredReport;

// Adapta apenas fatos disponíveis do torneio hidratado pelo servidor.
function adaptTournament(t, participantKey) {
  if (!t || typeof participantKey !== 'function') throw new TypeError('Torneio inválido');
  const candidates = new Set(collectMatches(t));
  const visit = (g, isGame = false) => {
    if (!g || typeof g !== 'object') return;
    if (isGame) candidates.add(g);
    for (const key of ['matches','rounds','groups','grupos','phaseRounds'])
      if (Array.isArray(g[key])) g[key].forEach(child => visit(child, key === 'matches'));
  };
  visit(t);
  const games = [];
  const starts = [];
  const resultTimes = new Map();
  for (const g of candidates) {
    if (g?.id == null) continue;
    const isBye = !!(g.isBye || g.isSitOut);
    const startedAt = isBye ? null : millis(g.startedAt);
    if (startedAt != null) starts.push(startedAt);
    const id=String(g.id);
    const confirmed=!!((g.winner || g.winnerKey || g.winnerUid ||
      (g.resultAt != null && Number.isFinite(g.scoreP1) && Number.isFinite(g.scoreP2))) && !g.pendingResult);
    games.push({id, isBye, status:confirmed ? 'completed' : 'pending'});
    if (!isBye) {
      const observed=confirmed ? millis(g.resultAt) : null;
      resultTimes.set(id,resultTimes.has(id) && resultTimes.get(id)!==observed ? null : observed);
    }
  }
  const participants = Array.isArray(t.participants)
    ? t.participants.map(participantKey).filter(k => typeof k === 'string' && k !== 'x' && k.length) : null;
  const awards = Array.isArray(t.titleAwards) ? t.titleAwards.filter(a => a && a.scope) : null;
  // Nomes iguais não identificam pessoas. Sem IDs, a contagem de títulos é desconhecida.
  const titles = awards && awards.every(a => a.winnerId || a.winnerUids?.length)
    ? awards.map(a => ({scopeId:JSON.stringify([a.scope, a.label || '', a.titleName || '', a.rank || null]), winnerIds:a.winnerUids?.length ? a.winnerUids.map(String) : [String(a.winnerId)]})) : null;
  const calendarDate = v => {
    if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d(?:$|T)/.test(v)) return null;
    const day=v.slice(0,10), n=Date.parse(day+'T00:00:00Z');
    return Number.isFinite(n) && new Date(n).toISOString().slice(0,10)===day ? day : null;
  };
  const dayA=calendarDate(t.startDate), dayB=calendarDate(t.endDate);
  const formatDay=day=>day.split('-').reverse().join('/');
  const periodLabel=dayA ? formatDay(dayA)+(dayB && dayB!==dayA ? ' a '+formatDay(dayB) : '')+' · período cadastrado' : null;
  const planned = millis(t.startDate);
  const rawStart = t.tournamentStarted;
  const officialStart = typeof rawStart === 'number' ? rawStart :
    typeof rawStart === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(rawStart) ? Date.parse(rawStart) : NaN;
  const hasOfficialStart = Number.isFinite(officialStart) && officialStart > 0 && officialStart <= 8640000000000000;
  const firstGameStart=starts.length ? Math.min(...starts) : null;
  const start=hasOfficialStart ? officialStart : firstGameStart;
  // O carimbo oficial pode ser gravado depois do primeiro jogo. O início
  // exibido tem sua própria fonte; o intervalo abaixo só valida os placares.
  const floor=firstGameStart===null ? start : Math.min(start,firstGameStart);
  const administrativeClosedAt=millis(t.finishedAt);
  const times=[...resultTimes.values()];
  const lastResultAt=floor!==null && administrativeClosedAt!==null && times.length &&
    times.every(value=>value!==null && value>=floor && value<=administrativeClosedAt)
    ? times.reduce((latest,value)=>Math.max(latest,value)) : null;
  return {periodLabel,planned:{start:planned},
    actual:{start,end:null,startSource:hasOfficialStart ? 'tournament' : starts.length ? 'first_match_startedAt' : null},
    administrativeClosedAt,lastResultAt,participants,matches:games.length ? games : null,titles,spectators:null,
    podiums:projectPodiums(t,[...candidates])};
}
module.exports.adaptTournament = adaptTournament;
