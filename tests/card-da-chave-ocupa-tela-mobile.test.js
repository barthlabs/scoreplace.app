/* Card de rodada estreita usa a largura útil e preserva espaço para nomes legíveis.
 * Exercita a regra CSS real e a régua canônica, não uma cópia do layout. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'css/components.css'), 'utf8');
const bracketCss = fs.readFileSync(path.join(root, 'css/bracket.css'), 'utf8');
const model = fs.readFileSync(path.join(root, 'js/views/bracket-model.js'), 'utf8');
const dashboard = fs.readFileSync(path.join(root, 'js/views/dashboard.js'), 'utf8');
const bracket = fs.readFileSync(path.join(root, 'js/views/bracket.js'), 'utf8');
const store = fs.readFileSync(path.join(root, 'js/store.js'), 'utf8');
let ok = 0;
function must(value, label) { assert.ok(value, label); ok++; console.log('  ✓ ' + label); }

const W = { window: null }; W.window = W;
vm.runInNewContext(model, W);
const dupla = W._cardNomeGeo(2), solo = W._cardNomeGeo(1);
must(dupla.maxRem >= 0.86 && solo.maxRem >= 0.94,
  'a régua canônica entrega fonte legível para dupla e individual');
must(dupla.boxH >= dupla.maxRem * 2.1 && solo.boxH >= solo.maxRem * 2.1,
  'a caixa canônica reserva duas linhas antes de reduzir a fonte');
must(/\.bracket-sticky-scroll-wrapper\s*\{[\s\S]{0,900}container-type\s*:\s*inline-size/.test(css) &&
  /\.bracket-scroll-container\s*\{[\s\S]{0,220}container-type\s*:\s*inline-size/.test(css) &&
  /\.bracket-columns-track\s*\{[\s\S]{0,340}width\s*:\s*100%\s*!important[\s\S]{0,160}min-width\s*:\s*100%\s*!important/.test(css) &&
  /@container\s*\(min-width\s*:\s*736px\)[\s\S]{0,600}width\s*:\s*calc\(\(100% - 1rem\) \/ 2\)\s*!important/.test(css) &&
  /@container\s*\(min-width\s*:\s*1112px\)[\s\S]{0,600}width\s*:\s*calc\(\(100% - 2rem\) \/ 3\)\s*!important/.test(css),
  'a grade usa uma, duas ou três colunas conforme a largura útil do painel');
must(/bracket-scroll-container[\s\S]{0,260}bracket-columns-track/.test(bracket) &&
  /bracket-round-column[\s\S]{0,160}min-width:280px/.test(bracket),
  'todos os renderizadores de chave entregam o mesmo trilho e as mesmas colunas');
must(/_dashProfileUids[\s\S]{0,900}add\(m && m\.p1Uid\)[\s\S]{0,80}add\(m && m\.p2Uid\)/.test(dashboard),
  'a dashboard pré-carrega também os UIDs de jogos individuais');
must(/\['team1Uids', 'p1', 'p1Uid'\][\s\S]{0,450}!uids\.length && m && m\[lado\[2\]\]/.test(dashboard),
  'a reserva de nome cobre o UID individual depois de confirmar a ausência do perfil público');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 844 } });
  const cards = (n) => Array.from({ length:n }, (_, i) =>
    '<div class="bracket-round-column" style="display:flex;min-width:280px"><div class="sp-match-card" style="padding:14px">Jogo ' + i + '</div></div>').join('');
  const track = (id, width, count, legacy) =>
    '<div id="' + id + '" class="' + (legacy ? 'bracket-scroll-container' : 'bracket-sticky-scroll-wrapper') + '" style="width:' + width + 'px;overflow-x:auto">' +
      '<div class="' + (legacy ? 'bracket-columns-track' : 'bracket-scroll-content') + '" style="display:inline-flex;gap:32px;min-width:max-content">' + cards(count) + '</div></div>';
  await page.setContent('<style>' + css + '</style>' + track('phone', 500, 2, true) + track('medium', 760, 3, true) + track('wide', 1120, 4, false));
  const r = await page.evaluate(() => {
    const sizes = (id) => Array.from(document.querySelector('#' + id).querySelectorAll('.bracket-round-column')).map((col) => ({ col: col.getBoundingClientRect().width, card: col.querySelector('.sp-match-card').getBoundingClientRect().width }));
    return { phone: sizes('phone'), medium: sizes('medium'), wide: sizes('wide') };
  });
  must(r.phone[0].col >= 498 && r.phone[0].card >= r.phone[0].col - 1,
    'em painel estreito o card ocupa a largura inteira (' + r.phone[0].col.toFixed(0) + 'px)');
  must(r.medium.slice(0, 2).every((x) => x.col >= 371 && x.col <= 373 && x.card >= x.col - 1),
    'em painel médio duas rodadas dividem a largura útil (' + r.medium[0].col.toFixed(0) + 'px cada)');
  must(r.wide.slice(0, 3).every((x) => x.col >= 361 && x.col <= 364 && x.card >= x.col - 1),
    'em painel largo três rodadas dividem a largura útil (' + r.wide[0].col.toFixed(0) + 'px cada)');
  const mobile = await browser.newPage({ viewport: { width:390, height:844 } });
  const fitAnchor = store.indexOf('var _PISO_QUEBRA =');
  const fitStart = store.lastIndexOf('(function() {', fitAnchor);
  const fitEnd = store.indexOf('})();', fitAnchor) + 4;
  assert.ok(fitStart >= 0 && fitEnd > fitStart, 'encontra a IIFE real do motor de ajuste');
  const fitSource = store.slice(fitStart, fitEnd);
  const cases = [
    ['dash', 'sp-mc-nm', 'Lucia Helena Silva Cerri 💬', 'data-mobile-two-line-maxrem="1"'],
    ['oper', 'sp-mc-nm', 'ANDREYA NOVAZZI 💬', 'data-mobile-two-line-maxrem="1"'],
    ['bracket', 'sp-mc-nm', 'Lucia Helena Silva Cerri 💬', 'data-mobile-two-line-maxrem="1"'],
    ['pending', 'sp-mc-pending-nm', 'Lucia Helena Silva Cerri', 'data-mobile-two-line-maxrem="1"']
  ];
  const nameMarkup = cases.map(([kind, cls, name, extra]) => {
    const context = kind === 'oper' ? 'sp-operations-replica' : kind === 'bracket' ? 'bracket-general-rounds-track' : '';
    const wrapperStart = context ? '<div class="' + context + '">' : '';
    const wrapperEnd = context ? '</div>' : '';
    return wrapperStart + '<div class="fit-case ' + kind + '"><div class="sp-mc-box sp-mc-mobile-grow" data-sp-card-name-box data-sp-one-line-h="1rem" data-sp-two-line-h="1.89rem" style="width:73px;--sp-box-h:1.89rem">' +
      '<span class="sp-name-fit ' + cls + '" data-maxrem="0.86" data-minrem="0.44" data-two-line-maxrem="0.71" data-mobile-maxrem="1" data-mobile-minpx="12" ' + extra + '>' + name + '</span></div></div>' + wrapperEnd;
  }).join('');
  await mobile.setContent('<style>' + css + bracketCss + '.fit-case{width:100px;margin:8px}.fit-case .sp-mc-box{width:73px}.fit-case .sp-name-fit{display:inline-flex;font-weight:600;line-height:1.2}</style>' + nameMarkup + '<div id="highlight"><div class="sp-match-card">José e Ana</div><div class="sp-match-card" style="display:none">José oculto</div></div>');
  await mobile.addScriptTag({ content: fitSource });
  const nameMetrics = await mobile.evaluate(() => {
    window._fitNames(document, 0);
    const names = Array.from(document.querySelectorAll('.fit-case .sp-name-fit'));
    return names.map(name => {
      const box = name.parentElement;
      return { kind:name.parentElement.parentElement.className, font:parseFloat(getComputedStyle(name).fontSize),
        whiteSpace:getComputedStyle(name).whiteSpace, boxHeight:box.getBoundingClientRect().height,
        nameHeight:name.getBoundingClientRect().height, boxWidth:box.getBoundingClientRect().width,
        scrollWidth:name.scrollWidth, clientWidth:name.clientWidth, text:name.textContent };
    });
  });
  must(nameMetrics.length === 4 && nameMetrics.every(m => m.font >= 12 && m.whiteSpace !== 'nowrap' &&
    m.boxHeight >= m.nameHeight && m.boxWidth === 73 && m.scrollWidth <= m.clientWidth + 1),
    'dashboard, operação, chave geral e vaga pendente usam o motor real, quebram e ficam legíveis acima de 12px: ' + JSON.stringify(nameMetrics));
  const highlightSource = bracket.slice(bracket.indexOf('window._bracketNorm = function'), bracket.indexOf('/* ── ABRIR/FECHAR O <details>'));
  await mobile.addScriptTag({ content:highlightSource });
  const highlights = await mobile.evaluate(() => {
    const root = document.getElementById('highlight');
    window._bracketHighlightQuery(root, 'jose');
    const found = Array.from(root.querySelectorAll('mark[data-bracket-search-highlight]')).map(mark => mark.textContent);
    window._bracketHighlightQuery(root, '');
    return { found, restored:root.querySelectorAll('mark').length === 0 && root.textContent.includes('José e Ana') };
  });
  must(highlights.found.length === 1 && highlights.found[0] === 'José' && highlights.restored,
    'busca destaca o nome com acento apenas nos jogos visíveis e limpa o destaque');
  const desktop = await browser.newPage({ viewport: { width:1200, height:844 } });
  await desktop.setContent('<style>' + css + bracketCss + '</style><div class="bracket-general-rounds-track"><div class="sp-mc-box"><span class="sp-name-fit sp-mc-nm">Nome longo</span></div></div><div class="sp-mc-box" style="width:73px;--sp-box-h:1.89rem"><span id="compact-desktop" class="sp-name-fit sp-mc-nm" data-maxrem="0.86" data-minrem="0.44" data-two-line-maxrem="0.71" data-mobile-maxrem="1" data-mobile-minpx="12" data-mobile-two-line-maxrem="1">ANDREYA NOVAZZI 💬</span></div>');
  const desktopMetrics = await desktop.evaluate(() => ({
    forced:parseFloat(getComputedStyle(document.querySelector('.bracket-general-rounds-track .sp-name-fit')).fontSize),
    compact:parseFloat(getComputedStyle(document.getElementById('compact-desktop')).fontSize)
  }));
  must(desktopMetrics.forced === 15,
    'chave geral e operação preservam a fonte fixa desktop de 15px: ' + JSON.stringify(desktopMetrics));
  await desktop.addScriptTag({ content: fitSource });
  const compact = await desktop.evaluate(() => { window._fitNames(document, 0); return parseFloat(getComputedStyle(document.getElementById('compact-desktop')).fontSize); });
  must(compact >= 11 && compact <= 12,
    'o dashboard em desktop preserva o ajuste compacto da caixa estreita, sem ativar o piso mobile: ' + compact);
  await desktop.close();
  await browser.close();
  console.log('\n✓ ' + ok + '/' + ok + ' passaram');
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
