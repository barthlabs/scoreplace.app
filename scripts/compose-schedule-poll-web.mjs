// O servidor importa o arquivo clássico para a grade de quadras. A montagem web
// acrescenta a regra do painel de propostas sem alterar esse artefato compartilhado.
export const schedulePollPath = '/js/views/schedule-poll.js';

const roundWindow = `  function _schDateFits(ms, win) {
    var tolerance = win.exactDeadline ? 0 : DAY;
    return Number.isFinite(ms) && ms >= win.startMs - tolerance && ms <= win.endMs + tolerance;
  }

  function _schWarnOutsideRound() {
    if (typeof showNotification === 'function') {
      showNotification('Fora do prazo', 'Escolha uma data dentro da janela da rodada.', 'warning');
    }
  }

  function _schRoundClosed(win) {
    return win.exactDeadline && win.startMs > win.endMs;
  }

  function _schWeeklyFits(t, m, weekdays, time) {
    var win = window._schWindow(t, m);
    return !win.exactDeadline || weekdays.every(function (day) {
      return !!_schResolveDayISO(time, day, t, m);
    });
  }

  window._schWindow = function (t, m) {
    var now = Date.now();
    var mode = t?.scheduleWindow?.mode;
    if (m && (mode == null || mode === 'participants') &&
        typeof window._matchCardRoundDeadlineMs === 'function') {
      var deadline = window._matchCardRoundDeadlineMs(t, m, { requireConfigured: true });
      if (deadline > 0) return { startMs: now, endMs: deadline, exactDeadline: true };
    }`;

export function composeSchedulePollWeb(source) {
  function replace(before, after, expected = 1) {
    const segments = source.split(before);
    if (segments.length !== expected + 1) {
      throw new Error('schedule-poll web: ponto de composição mudou (' +
        (segments.length - 1) + '/' + expected + '): ' + before.trim().split('\n')[0]);
    }
    source = segments.join(after);
  }

  replace('  window._schWindow = function (t) {\n    var now = Date.now();', roundWindow);
  replace('window._schWindow(t);', 'window._schWindow(t, m);', 6);
  replace('function _schResolveISO(opt, t)', 'function _schResolveISO(opt, t, m)');
  replace('function _schResolveDayISO(time, wd, t)', 'function _schResolveDayISO(time, wd, t, m)');
  replace('_schResolveISO(o, t)', '_schResolveISO(o, t, m)');
  replace('_schResolveDayISO(o.time, wd, t)', '_schResolveDayISO(o.time, wd, t, m)');
  replace('_schResolveDayISO(o.time, o.weekdays[0], t)', '_schResolveDayISO(o.time, o.weekdays[0], t, m)');

  // A mesma janela valida a entrada do jogador e o resultado do consenso.
  replace("    if (!opt) return '';\n    if (opt.kind === 'date'",
    "    if (!opt) return '';\n    var win = window._schWindow(t, m);\n    if (opt.kind === 'date'");
  replace('    var win = window._schWindow(t, m);\n    var wds =', '    var wds =');
  replace("      return isNaN(d.getTime()) ? '' : d.toISOString();",
    "      return isNaN(d.getTime()) || (win.exactDeadline && !_schDateFits(d.getTime(), win)) ? '' : d.toISOString();");
  replace("new Date(ymd + 'T12:00:00-03:00').getDay()", "new Date(ymd + 'T12:00:00Z').getUTCDay()", 2);
  replace('d2.getTime() >= win.startMs) return d2.toISOString();',
    'd2.getTime() >= win.startMs && (!win.exactDeadline || _schDateFits(d2.getTime(), win))) return d2.toISOString();', 2);
  replace("if (isNaN(ms) || ms < win.startMs - DAY || ms > win.endMs + DAY) { if (typeof showNotification === 'function') showNotification('Fora do prazo', 'Escolha uma data dentro da janela da rodada.', 'warning'); return; }",
    'if (!_schDateFits(ms, win)) { _schWarnOutsideRound(); return; }', 2);

  const weeklyOption = "    s.options.push({ id: 'so_' + Date.now() + '_' + _rand(), kind: 'weekly'";
  const snapshotBeforeWeeklyOption = '    var prev = _snapshot(m); var s = _ensureSchedule(m);\n' + weeklyOption;
  replace(snapshotBeforeWeeklyOption,
    '    if (!_schWeeklyFits(t, m, wds, time)) { _schWarnOutsideRound(); return; }\n' + snapshotBeforeWeeklyOption);
  replace('      opt.weekdays = wds; opt.time = wtime;',
    '      if (!_schWeeklyFits(t, m, wds, wtime)) { _schWarnOutsideRound(); return; }\n      opt.weekdays = wds; opt.time = wtime;');
  const playerVote = '    var prev = _snapshot(m); var s = _ensureSchedule(m);\n';
  for (const voteStart of ['    var mine = s.votes[cu.uid]', '    var mine = s.dayVotes[cu.uid]']) {
    replace(playerVote + voteStart,
      '    if (_schRoundClosed(window._schWindow(t, m))) { _schWarnOutsideRound(); return; }\n' + playerVote + voteStart);
  }

  replace('    var addHtml = isPlayer ? (',
    "    var closed = _schRoundClosed(win);\n" +
    "    if (closed) optsHtml = '<fieldset disabled style=\"border:0;padding:0;margin:0;min-width:0;\">' + optsHtml + '</fieldset>';\n" +
    "    var addHtml = closed ? '<p role=\"status\">Prazo encerrado.</p>' : isPlayer ? (");
  return source;
}
