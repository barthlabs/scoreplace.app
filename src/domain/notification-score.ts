namespace ScoreplaceNotificationScore {
  /** Apresentação compartilhada de placares. Não altera o contrato persistido. */
  type SetScore = { p1?: number | string | null; p2?: number | string | null; label?: string; superTiebreak?: boolean };
  type Scoreboard = { p1?: string; p2?: string; sets: SetScore[]; winner?: string };
  type Escape = (value: string) => string;
  type WinnerSide = (scoreboard: Scoreboard) => number | null;

  export function renderScoreboard(b: Scoreboard | null | undefined, safe: Escape, winner: WinnerSide): string {
    if (!b || !Array.isArray(b.sets) || !b.sets.length) return '';
    const heads = b.sets.map((set, i) =>
      '<th scope="col">' + safe(set?.label || (set?.superTiebreak ? 'STB' : 'Set ' + (i + 1))) + '</th>'
    ).join('');
    const winningSide = winner(b);
    const row = (name: string | undefined, side: 'p1' | 'p2'): string => {
      const won = winningSide === (side === 'p1' ? 1 : 2);
      const names = String(name || '?').split(/\s+\/\s+/).filter(Boolean);
      const longest = names.reduce((n, value) => Math.max(n, Array.from(value).length), 0);
      const size = longest > 28 ? ' sp-notif-team-very-long' : longest > 19 ? ' sp-notif-team-long' : '';
      const cells = b.sets.map(set => {
        const a = set?.p1, c = set?.p2, value = set?.[side];
        const valid = a != null && c != null && a !== '' && c !== '' && Number.isFinite(Number(a)) && Number.isFinite(Number(c));
        const state = !valid || Number(a) === Number(c) ? '' :
          (side === 'p1' ? Number(a) > Number(c) : Number(c) > Number(a)) ? ' sp-notif-set-win' : ' sp-notif-set-loss';
        return '<td class="sp-notif-set' + state + '">' + safe(String(value != null ? value : '–')) + '</td>';
      }).join('');
      return '<tr><th scope="row" class="sp-notif-team' + size + (won ? ' sp-notif-team-win' : '') + '"' +
        (won ? ' aria-label="' + safe(name + ' — vencedor') + '"' : '') + '>' +
        names.map(n => '<span class="sp-notif-player">' + safe(n) + '</span>').join('') + '</th>' + cells + '</tr>';
    };
    return '<div class="sp-notif-score"><table><thead><tr><th scope="col" aria-label="Equipe"></th>' +
      heads + '</tr></thead><tbody>' + row(b.p1, 'p1') + row(b.p2, 'p2') + '</tbody></table></div>';
  }
}
declare const module: { exports?: unknown } | undefined;
if (typeof module !== 'undefined' && module) module.exports = ScoreplaceNotificationScore;
