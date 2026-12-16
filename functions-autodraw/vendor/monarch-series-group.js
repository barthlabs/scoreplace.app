// Trio operacional Rei/Rainha: mesma identidade de grupo e mesmo dia no fuso do evento.
(function (root) {
  'use strict';
  var dayCore = typeof module !== 'undefined' && module.exports
    ? require('./match-day.js') : root.ScoreplaceMatchDay;
  function gameNumber(match) { return Number(match._gameNum || match.scheduledGameNumber || 0); }
  function sameSeries(a, b) {
    return a && b && a.isMonarch === true && b.isMonarch === true && !a.isTieBreak && !b.isTieBreak &&
      String(a.category || '') === String(b.category || '') &&
      String(a.rotationSeries || '') === String(b.rotationSeries || '') &&
      Number(a.phaseIndex || 0) === Number(b.phaseIndex || 0) &&
      String(a.round) === String(b.round) && String(a.monarchGroup) === String(b.monarchGroup);
  }
  function groupFor(tournament, match, matches) {
    if (!tournament || tournament.externalOfficialDraw === true || !match || match.id == null ||
        match.isMonarch !== true || match.isTieBreak || match.monarchGroup == null || match.round == null ||
        (!match.category && !match.rotationSeries) || !Array.isArray(matches)) return null;
    var unique = new Map();
    matches.forEach(function (item) {
      if (item && item.id != null && !unique.has(String(item.id))) unique.set(String(item.id), item);
    });
    var group = Array.from(unique.values()).filter(function (item) { return sameSeries(item, match); });
    if (group.length !== 3 || !group.some(function (item) { return String(item.id) === String(match.id); })) return null;
    var zone = tournament.timeZone || tournament.timezone || tournament.fusoHorario || dayCore.eventZone(tournament);
    var days = group.map(function (item) { return dayCore.matchDay(item, zone); });
    var known = days.filter(Boolean);
    if (new Set(known).size > 1) return null;
    // Legado sem horário de partida só é seguro quando a própria agenda tem um dia.
    if (known.length !== 3 && (!Array.isArray(tournament.scheduleWindow?.days) ||
        tournament.scheduleWindow.days.length !== 1)) return null;
    group.sort(function (a, b) {
      var an = gameNumber(a), bn = gameNumber(b);
      if (an > 0 && bn > 0 && an !== bn) return an - bn;
      return (dayCore.timestamp(a.scheduledAt) || 0) - (dayCore.timestamp(b.scheduledAt) || 0) ||
        String(a.id).localeCompare(String(b.id));
    });
    return group;
  }
  var api = { groupFor: groupFor };
  root.ScoreplaceMonarchSeriesGroup = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
