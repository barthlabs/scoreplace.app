'use strict';
/* A dupla não pode ter a geometria alterada pelo tamanho do nome.
 * Cenário real informado: "Leila Arida" cabe em uma linha; "Lucia Helena Silva Cerri"
 * usa duas linhas com fonte menor. Ambas reservam duas linhas: nome longo não aumenta
 * o card e nome curto não o encolhe. */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const CSS = read('css/components.css') + '\n' + read('css/bracket.css');
const STORE = read('js/store.js');
const BRACKET = read('js/views/bracket.js');
const DASHBOARD = read('js/views/dashboard.js');
const TOURNAMENTS = read('js/views/tournaments.js');
const VENDOR_TOURNAMENTS = read('functions-autodraw/vendor/tournaments.js');
const CATEGORIES = read('js/views/tournaments-categories.js');
const VENDOR_CATEGORIES = read('functions-autodraw/vendor/tournaments-categories.js');
const i = STORE.indexOf('window._fitNameToBox = _fitOne;');
const FIT = STORE.slice(STORE.lastIndexOf('\n(function() {', i), STORE.indexOf('\n})();', i) + 6);
let ok = 0;
function must(v, m) { assert.ok(v, m); ok++; console.log('  ✓ ' + m); }

must(/twoLineMaxRem/.test(read('js/views/bracket-model.js')),
  'a geometria canônica declara um teto específico para duas linhas');
const recentIni = DASHBOARD.indexOf('// ── Últimos resultados confirmados');
const recentFim = DASHBOARD.indexOf('// Agrupa por (grupo + torneio)', recentIni);
const recent = DASHBOARD.slice(recentIni, recentFim);
must(/data-two-line-maxrem/.test(BRACKET) && /data-sp-card-name-box/.test(BRACKET) &&
  recent.includes('window.renderMatchCard(m2'),
  'Últimos Resultados usa o mesmo contrato adaptativo da chave, por delegação');
must(!/data-fit-group/.test(BRACKET) && !/data-fit-group/.test(DASHBOARD),
  'nenhum render força o nome curto a acompanhar a quebra do parceiro');
must(/--sp-match-team-member-gap:1px/.test(CSS) && /\.sp-mc-col\{[^}]*justify-content:flex-start[^}]*gap:var\(--sp-match-team-member-gap\)/.test(CSS) && recent.includes('window.renderMatchCard(m2'),
  'dashboard e chave usam a mesma variável canônica de 1px, sem vão elástico, entre integrantes da dupla');
must(/data-mr-card="1"/.test(DASHBOARD) && /data-nov-card="1"/.test(DASHBOARD),
  'todo wrapper de card de resultados e novidades declara o atributo que estica a fileira');
must(TOURNAMENTS === VENDOR_TOURNAMENTS && CATEGORIES === VENDOR_CATEGORIES,
  'vendor do AutoDraw é idêntico às fontes de detalhe e de duração total');

(async function () {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 300 } });
  const pessoa = (id, nome) => '<div class="sp-mc-side"><i style="width:22px;height:22px;flex:0 0 22px"></i>' +
  '<div class="sp-mc-box sp-mc-mobile-grow" data-sp-card-name-box data-sp-one-line-h="1.03rem" data-sp-two-line-h="1.89rem" style="--sp-box-h:1.89rem"><span id="' + id + '" class="sp-name-fit sp-mc-nm" ' +
    'data-maxrem="0.86" data-minrem="0.44" data-two-line-maxrem="0.71" data-mobile-maxrem="1" data-mobile-minpx="12" data-mobile-two-line-maxrem="1">' + nome + '</span></div></div>';
  await p.setContent('<style>' + CSS + '</style><main style="width:130px"><div class="sp-mc-col" id="dupla">' +
    pessoa('leila', 'Leila Arida') + pessoa('lucia', 'Lucia Helena Silva Cerri') + '</div></main>');
  await p.evaluate((code) => { eval(code); window._fitNames(document, 0); }, FIT);
  await p.waitForTimeout(250);
  const m = await p.evaluate(() => {
    const one = (id) => {
      const el = document.getElementById(id), box = el.parentElement;
      const range = document.createRange(); range.selectNodeContents(el);
      const cs = getComputedStyle(el), root = parseFloat(getComputedStyle(document.documentElement).fontSize);
      return { lines: [...range.getClientRects()].length, fs: parseFloat(cs.fontSize) / root, fontPx: parseFloat(cs.fontSize),
        height: box.getBoundingClientRect().height, cut: el.scrollWidth > box.clientWidth + 1 || el.scrollHeight > box.clientHeight + 1 };
    };
    const a = document.getElementById('leila').parentElement.parentElement.getBoundingClientRect();
    const b = document.getElementById('lucia').parentElement.parentElement.getBoundingClientRect();
    return { leila: one('leila'), lucia: one('lucia'), gap: parseFloat(getComputedStyle(document.getElementById('dupla')).gap), rowGap: b.top - a.bottom };
  });
  must(m.leila.lines === 1, 'Leila Arida permanece em uma linha');
  must(m.lucia.lines === 2, 'Lucia Helena Silva Cerri usa duas linhas');
  must(m.leila.fontPx >= 12 && m.lucia.fontPx >= 12,
    'no celular, nome curto e comprido respeitam o piso de 12px');
must(m.leila.height <= m.lucia.height + 0.5, 'no celular, a caixa do nome longo pode crescer sem cortar o curto');
  must(m.gap === 1 && Math.abs(m.rowGap - 1) < 0.5, 'o espaço canônico entre participantes é 1px, sem linha vazia');
  must(!m.leila.cut && !m.lucia.cut, 'nenhum dos dois nomes é truncado');
  await p.setViewportSize({ width: 800, height: 300 });
  const desktopOrder = await p.evaluate(() => {
    document.querySelectorAll('.sp-name-fit').forEach(el => el.removeAttribute('data-fitted'));
    window._fitNames(document, 0);
    return ['leila','lucia'].map(id => {
      const el = document.getElementById(id);
      return { font:parseFloat(getComputedStyle(el).fontSize), height:el.parentElement.getBoundingClientRect().height };
    });
  });
  must(desktopOrder[0].font > desktopOrder[1].font && Math.abs(desktopOrder[0].height - desktopOrder[1].height) < 0.5,
    'no desktop, o nome curto continua maior e ambos reservam a mesma altura: ' + JSON.stringify(desktopOrder));
  await p.setContent('<style>' + CSS + '</style><table style="table-layout:fixed;width:220px"><tr>' +
    '<td class="sp-monarch-standings-name" style="width:82px"><div class="sp-monarch-standings-box" data-sp-card-name-box data-sp-one-line-h="2.3rem" data-sp-two-line-h="2.3rem">' +
    '<span class="sp-name-fit" data-maxrem="0.85" data-minrem="0.34" data-two-line-maxrem="0.85">Maria Florencia Garmendia Ferreira</span></div></td></tr></table>');
  await p.evaluate((code) => { eval(code); window._fitNames(document, 0); }, FIT);
  await p.waitForTimeout(250);
  const standings = await p.evaluate(() => {
    const el = document.querySelector('.sp-monarch-standings-box > .sp-name-fit');
    const box = el.parentElement;
    const range = document.createRange(); range.selectNodeContents(el);
    return { lines: range.getClientRects().length, font: parseFloat(getComputedStyle(el).fontSize),
      cut: el.scrollHeight > box.clientHeight || el.scrollWidth > box.clientWidth + 1,
      height: box.getBoundingClientRect().height };
  });
  must(standings.lines <= 2 && !standings.cut && standings.height > 30,
    'nome extenso na classificação encolhe até duas linhas sem alterar a altura da linha');
  await b.close();
  console.log('\n✅ nome curto e longo no mesmo box — ' + ok + ' verificações');
})();
