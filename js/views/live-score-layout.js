/* Apresentação web das placas de games e dos nomes no placar ao vivo. */
(function () {
  if (document.documentElement.classList.contains('sp-native')) return;

  const originalSizes = new WeakMap();
  let canvas;
  let overlay;
  let frame = 0;
  const contentObserver = new MutationObserver(schedule);
  const styleObserver = new MutationObserver(schedule);

  function baseSize(element) {
    if (!originalSizes.has(element)) {
      originalSizes.set(element, parseFloat(element.style.fontSize));
    }
    return originalSizes.get(element);
  }

  function fitName(name) {
    const base = baseSize(name);
    if (!(base > 0)) return;
    name.style.fontSize = base + 'px';
    if (name.scrollWidth > name.clientWidth) {
      const size = Math.max(10, Math.floor(base * name.clientWidth / name.scrollWidth));
      name.style.fontSize = size + 'px';
    }
  }

  function ink(font, text) {
    if (!canvas) canvas = document.createElement('canvas').getContext('2d');
    if (!canvas) return null;
    canvas.font = font;
    const m = canvas.measureText(text);
    return Number.isFinite(m.fontBoundingBoxAscent) && Number.isFinite(m.fontBoundingBoxDescent) &&
      m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0 ? m : null;
  }

  function fitGame(number) {
    const plate = number.parentElement;
    const base = baseSize(number);
    if (!(base > 0) || !plate.clientHeight || !plate.clientWidth) return;
    const plateStyle = getComputedStyle(plate);
    const style = getComputedStyle(number);
    const font = px => style.fontWeight + ' ' + px + 'px ' + style.fontFamily;
    const text = number.textContent.trim();
    const metrics = ink(font(base), text);
    const history = number.previousElementSibling;
    let width = plate.clientWidth - parseFloat(plateStyle.paddingLeft) - parseFloat(plateStyle.paddingRight);
    if (history) width -= history.getBoundingClientRect().width + (parseFloat(plateStyle.columnGap) || 0);
    const height = plate.clientHeight * 0.88;
    const textWidth = metrics
      ? Math.max(metrics.width, metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight) + base * 0.012
      : Math.max(1, number.scrollWidth) * base / parseFloat(style.fontSize);
    const textHeight = metrics ? metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent + base * 0.012 : base;
    const size = Math.max(1, Math.floor(base * Math.min(1, width / textWidth, height / textHeight)));
    const fitted = metrics && ink(font(size), text);
    const shift = fitted
      ? (fitted.actualBoundingBoxAscent - fitted.actualBoundingBoxDescent - fitted.fontBoundingBoxAscent + fitted.fontBoundingBoxDescent) / 2
      : 0;
    number.style.fontSize = size + 'px';
    number.style.transform = 'translateY(' + shift + 'px)';
    number.style.webkitTextStrokeWidth = (size * 0.012) + 'px';
  }

  function schedule() {
    if (frame || !overlay) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!overlay?.isConnected) return;
      overlay.querySelectorAll('.ls-name').forEach(fitName);
      overlay.querySelectorAll('.ls-g-num').forEach(fitGame);
    });
  }

  function connect() {
    const current = document.getElementById('live-scoring-overlay');
    if (overlay === current) return;
    contentObserver.disconnect();
    styleObserver.disconnect();
    window.removeEventListener('resize', schedule);
    cancelAnimationFrame(frame);
    frame = 0;
    overlay = current;
    if (!overlay) return;
    contentObserver.observe(overlay, { childList:true, subtree:true, characterData:true });
    styleObserver.observe(overlay, { attributes:true, attributeFilter:['style'] });
    window.addEventListener('resize', schedule);
    document.fonts?.ready.then(() => { if (overlay === current) schedule(); });
    schedule();
  }

  new MutationObserver(connect).observe(document.body, { childList:true });
  connect();
})();
