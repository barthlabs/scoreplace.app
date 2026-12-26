namespace ScoreplaceNotificationScore {
  /** Apresentação compartilhada de placares. Não altera o contrato persistido. */
  type SetScore = { p1?: number | string | null; p2?: number | string | null; label?: string; superTiebreak?: boolean };
  type Scoreboard = { p1?: string; p2?: string; sets: SetScore[]; winner?: string };
  type Escape = (value: string) => string;
  type WinnerSide = (scoreboard: Scoreboard) => number | null;

  export function renderScoreboard(b: Scoreboard | null | undefined, safe: Escape, winner: WinnerSide, reflowLabel?: string): string {
    if (!b || !Array.isArray(b.sets) || !b.sets.length) return '';
    const labels = b.sets.map((set, i) => set?.label || (set?.superTiebreak ? 'STB' : 'Set ' + (i + 1)));
    const role = (name: string): string => reflowLabel ? ' role="' + name + '"' : '';
    const heads = labels.map((label, index) => {
      const text = safe(label);
      const content = reflowLabel && b.sets[index]?.label ? '<span class="sp-notif-set-label">' + text + '</span>' : text;
      return '<th scope="col"' + role('columnheader') + '>' + content + '</th>';
    }).join('');
    const winningSide = winner(b);
    const row = (name: string | undefined, side: 'p1' | 'p2'): string => {
      const won = winningSide === (side === 'p1' ? 1 : 2);
      const names = String(name || '?').split(/\s+\/\s+/).filter(Boolean);
      const longest = names.reduce((n, value) => Math.max(n, Array.from(value).length), 0);
      const size = longest > 28 ? ' sp-notif-team-very-long' : longest > 19 ? ' sp-notif-team-long' : '';
      const cells = b.sets.map((set, index) => {
        const a = set?.p1, c = set?.p2, value = set?.[side];
        const valid = a != null && c != null && a !== '' && c !== '' && Number.isFinite(Number(a)) && Number.isFinite(Number(c));
        const state = !valid || Number(a) === Number(c) ? '' :
          (side === 'p1' ? Number(a) > Number(c) : Number(c) > Number(a)) ? ' sp-notif-set-win' : ' sp-notif-set-loss';
        const points = String(value != null ? value : '–');
        const label = reflowLabel ? ' aria-label="' + safe(labels[index] + ': ' + points) + '"' : '';
        return '<td class="sp-notif-set' + state + '"' + role('cell') + label + '>' + safe(points) + '</td>';
      }).join('');
      return '<tr' + role('row') + '><th scope="row" class="sp-notif-team' + size + (won ? ' sp-notif-team-win' : '') + '"' + role('rowheader') +
        (won ? ' aria-label="' + safe(name + ' — vencedor') + '"' : '') + '>' +
        names.map(n => '<span class="sp-notif-player">' + safe(n) + '</span>').join('') + '</th>' + cells + '</tr>';
    };
    const manySets = b.sets.length >= 4;
    const layout = reflowLabel ? ' data-notif-score-reflow="' + (manySets ? 'wide' : 'compact') +
      '" style="--sp-notif-set-count:' + b.sets.length + '"' +
      (manySets ? ' role="region" tabindex="0" aria-label="' + safe(reflowLabel) + '"' : '') : '';
    return '<div class="sp-notif-score"' + layout + '><table' + role('table') + '><thead' + role('rowgroup') +
      '><tr' + role('row') + '><th scope="col" aria-label="Equipe"' + role('columnheader') + '></th>' +
      heads + '</tr></thead><tbody' + role('rowgroup') + '>' + row(b.p1, 'p1') + row(b.p2, 'p2') + '</tbody></table></div>';
  }
}
declare const module: { exports?: unknown } | undefined;
if (typeof module !== 'undefined' && module) module.exports = ScoreplaceNotificationScore;
