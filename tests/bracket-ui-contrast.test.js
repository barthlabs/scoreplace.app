'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { runInNewContext } = require('node:vm');

const read = (file) => readFileSync(resolve(__dirname, '..', file), 'utf8');
const palette = read('css/style.css');
const components = read('css/components.css');
const bracketCss = read('css/bracket.css');
const store = read('js/store.js');
const bracket = read('js/views/bracket.js');
const tournaments = read('js/views/tournaments.js');
const rules = read('js/views/rules.js');

function declarations(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp('(?:^|\\n)' + escaped + '\\s*\\{([^}]+)\\}'));
  assert.ok(match, 'Regra ausente: ' + selector);
  return match[1];
}

function property(source, name) {
  const match = source.match(new RegExp('(?:^|;)\\s*' + name + '\\s*:\\s*([^;\\n]+)'));
  assert.ok(match, 'Declaração ausente: ' + name);
  return match[1].trim();
}

function rgb(hex) {
  assert.match(hex, /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i);
  const digits = hex.slice(1);
  const channels = digits.length === 3 ? [...digits].map((digit) => digit.repeat(2)) : digits.match(/../g);
  return channels.map((channel) => parseInt(channel, 16));
}

function blend(foreground, background, opacity) {
  return foreground.map((channel, index) => channel * opacity + background[index] * (1 - opacity));
}

function luminance(color) {
  const linear = color.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(label, foreground, background, minimum = 4.5) {
  const levels = [luminance(foreground), luminance(background)];
  const ratio = (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
  assert.ok(ratio >= minimum, label + ': ' + ratio.toFixed(2) + ' < ' + minimum);
}

const blue = declarations(palette, ':root, [data-theme="dark"]');
const card = rgb(property(blue, '--bg-card'));
const bright = rgb(property(blue, '--text-bright'));
const baseButton = declarations(components, '.btn');
const buttonInk = rgb(property(baseButton, 'color'));

const tokens = declarations(bracketCss, ':root');
for (const medal of ['gold', 'silver', 'bronze']) {
  const token = '--sp-classif-' + medal + '-ink';
  contrast(medal, rgb(property(tokens, token)), card);
  assert.ok(store.includes('var(' + token + ')'), 'Classificação da ficha usa ' + token);
  assert.equal(bracket.split('var(' + token + ')').length - 1, 2, 'Chaves simples e dupla usam ' + token);
}
const classification = store.slice(store.indexOf('window._renderClassifBlock ='));
assert.match(classification, /<summary style="[^"]*color:var\(--text-bright\)[^"]*background:var\(--bg-card\)/);
contrast('Resumo da classificação', bright, card);
assert.equal(bracket.split('class="sp-bracket-match-number"').length - 1, 2);
contrast('Número do jogo', rgb(property(declarations(
  bracketCss, '#inline-bracket-container .sp-bracket-match-number'), 'color')), card);

const active = declarations(bracketCss, '.bracket-presentation-switch button.active');
const mix = property(active, 'background').match(/^color-mix\(in srgb, var\(--primary-color\) (\d+)%, var\(--bg-card\)\)$/);
assert.ok(mix, 'Fundo da aba selecionada deve ser medido sobre o cartão');
const tab = blend(rgb(property(blue, '--primary-color')), card, Number(mix[1]) / 100);
assert.equal(property(active, 'border-color'), 'var(--text-bright)');
contrast('Texto da aba selecionada', bright, tab);
contrast('Borda da aba selecionada sobre a aba', bright, tab, 3);
contrast('Borda da aba selecionada junto ao cartão', bright, card, 3);

const matchControls = '#inline-bracket-container .sp-match-card ';
const viewBracket = '.btn.btn-primary.sp-view-bracket';
assert.equal(tournaments.split('hover-lift sp-view-bracket').length - 1, 2);
for (const [scope, variant] of [[matchControls, '.btn-danger'], [matchControls, '.btn-live'],
  [matchControls, '.btn-warning'], ['', viewBracket]]) {
  const base = declarations(bracketCss, scope + variant);
  const original = declarations(components, variant === viewBracket ? '.btn-primary' : variant);
  const needsScopedHover = variant !== '.btn-warning';
  const hover = needsScopedHover ? declarations(bracketCss, scope + variant + ':hover') :
    declarations(components, variant + ':hover');
  const ink = /(?:^|;)\s*color:/.test(base) ? rgb(property(base, 'color')) : buttonInk;
  const normal = /(?:^|;)\s*background:/.test(base) ? base : original;
  contrast(variant, ink, rgb(property(normal, 'background')));
  contrast(variant + ' hover', ink, rgb(property(hover, 'background')));
}

const source = store.match(/window\._devWhatsAppBtnHtml = function \(opts\) \{[\s\S]+?\n\};/);
assert.ok(source, 'Renderizador de contato ausente');
const window = {};
runInNewContext(source[0], { window });
for (const twoLine of [false, true]) {
  const html = window._devWhatsAppBtnHtml({ twoLine });
  const label = html.match(/aria-label="([^"]+)"/)[1];
  const visibleText = html.replace(/<svg[\s\S]*?<\/svg>/, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(visibleText, 'Fale com o Desenvolvedor');
  assert.equal(label, visibleText);
  const styles = html.match(/<button[^>]*style="([^"]+)"/)[1];
  contrast('Contato', rgb(property(styles, 'color')), rgb(property(styles, 'background')));
  assert.match(html, /<svg [^>]*fill="currentColor"/);
}
const editRules = rules.match(/<button class="sp-edit-tournament-rules" onclick="window\.openEditModal[^"]*" style="([^"]+)"/);
assert.ok(editRules, 'Ação de edição do regulamento ausente');
const tint = property(editRules[1], 'background').match(/^rgba\((\d+),(\d+),(\d+),(0?\.\d+)\)$/);
assert.ok(tint, 'Medir o fundo composto do botão de regulamento');
const composed = blend(tint.slice(1, 4).map(Number), card, Number(tint[4]));
contrast('Editar regulamento', rgb(property(editRules[1], 'color')), composed);

console.log('✓ Contraste da chave e do regulamento, classificação e rótulo de contato');
