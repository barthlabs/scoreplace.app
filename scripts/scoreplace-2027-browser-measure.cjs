'use strict';
const { summarize } = require('./scoreplace-2027-statistics.cjs');
const WARMUP = 2;
const SAMPLES = 20;

// Mede inserção de HTML já produzido e dois quadros. O custo de gerar o template fica fora.
async function measure(page, html) {
  const renders = [];
  const keyboards = [];
  for (let i = 0; i < WARMUP + SAMPLES; i++) {
    const render = await page.evaluate(async content => {
      document.activeElement?.blur?.();
      const main = document.querySelector('main');
      const start = performance.now();
      main.innerHTML = content;
      main.getBoundingClientRect();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return performance.now() - start;
    }, html);
    await page.evaluate(() => {
      window.__spKeyboardSample = new Promise(resolve => {
        document.addEventListener('keydown', () => {
          const start = performance.now();
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)));
        }, { once: true, capture: true });
      });
    });
    await page.keyboard.press('Tab');
    const keyboard = await page.evaluate(() => window.__spKeyboardSample);
    if (i >= WARMUP) {
      renders.push(render);
      keyboards.push(keyboard);
    }
  }
  return { renderizacaoDomMs: summarize(renders), tecladoSinteticoMs: summarize(keyboards) };
}
module.exports = { measure, WARMUP, SAMPLES };
