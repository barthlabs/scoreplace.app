// Fixture do render anterior à extração TypeScript. Usada na comparação de paridade.
function _scoreboardHtml(n) {
      var b = n && n.scoreboard;
      if (!b || !Array.isArray(b.sets) || !b.sets.length) return '';
      var safe = window._safeHtml;
      var heads = b.sets.map(function (set, i) {
        return '<th scope="col">' + safe((set && set.label) || ((set && set.superTiebreak) ? 'STB' : 'Set ' + (i + 1))) + '</th>';
      }).join('');
      var winnerSide = _notifWinnerSide(b);
      // O payload legado usa " / " para separar parceiros. Cada nome tem sua linha.
      // Não separar barras internas sem espaços nem alterar o texto original.
      var teamNames = function (name) {
        return String(name || '?').split(/\s+\/\s+/).filter(Boolean);
      };
      var row = function (name, side) {
        var won = winnerSide === (side === 'p1' ? 1 : 2);
        var names = teamNames(name);
        var longest = names.reduce(function (n, value) { return Math.max(n, Array.from(value).length); }, 0);
        var nameSize = longest > 28 ? ' sp-notif-team-very-long' : longest > 19 ? ' sp-notif-team-long' : '';
        var cells = b.sets.map(function (set) {
          var a = set && set.p1, c = set && set.p2;
          var value = set && set[side];
          var valid = a != null && c != null && a !== '' && c !== '' && Number.isFinite(Number(a)) && Number.isFinite(Number(c));
          var state = !valid || Number(a) === Number(c) ? '' :
            ((side === 'p1' ? Number(a) > Number(c) : Number(c) > Number(a)) ? ' sp-notif-set-win' : ' sp-notif-set-loss');
          return '<td class="sp-notif-set' + state + '">' + safe(String(value != null ? value : '–')) + '</td>';
        }).join('');
        return '<tr><th scope="row" class="sp-notif-team' + nameSize + (won ? ' sp-notif-team-win' : '') + '"' + (won ? ' aria-label="' + safe(name + ' — vencedor') + '"' : '') + '>' + names.map(function (n) { return '<span class="sp-notif-player">' + safe(n) + '</span>'; }).join('') + '</th>' + cells + '</tr>';
      };
      return '<div class="sp-notif-score"><table><thead><tr><th scope="col" aria-label="Equipe"></th>' +
        heads + '</tr></thead><tbody>' + row(b.p1, 'p1') + row(b.p2, 'p2') + '</tbody></table></div>';
    }
