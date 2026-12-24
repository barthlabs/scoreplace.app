/* Editor da tela No ar: a prévia usa o mesmo renderer da janela de produção. */
(function () {
  'use strict';
  var Core = window.ScoreplaceTvLayout;
  if (!Core) return;
  var ResultPolicy = window.ScoreplaceTvResultVisibility;
  var labels = { header: 'Cabeçalho', courts: 'Em quadra', upcoming: 'Próximos jogos', rankings: 'Classificação', results: 'Últimos resultados', qr: 'QR do aplicativo', logo: 'Logo do torneio',
    live1: 'Partida 1', live2: 'Partida 2', live3: 'Partida 3', live4: 'Partida 4',
    standing1: 'Classificação 1', standing2: 'Classificação 2', standing3: 'Classificação 3', standing4: 'Classificação 4' };
  var cardLabels = { court: 'Quadra', number: 'Número do jogo', category: 'Categoria', teams: 'Times', players: 'Atletas', score: 'Placar', timer: 'Relógio' };
  var draft = null, screens = null, activePhase = 0, activeLiveScreen = null, savedActiveLiveScreen = null, touched = false, forceLayoutSave = false, forceMainSave = false, mounted = null, pendingSet = false, resizeObserver = null, snapshot = null, savedBaseline = '', savedDefaultLayout = '', layoutIsSaved = false, derivedUnavailable = false;
  var resultConfig = ResultPolicy && ResultPolicy.empty(), resultBaseline = '', resultExplicit = false, resultSavedExplicit = false, resultInvalid = false, resultPanelOpen = false;
  var venueLogo = '', venueLogoKey = '';
  var Density = window.ScoreplaceTvContentDensity;
  var densityDraft = Density ? Density.defaults() : null, densitySaved = JSON.stringify(densityDraft), densityError = '', densityReadError = false, densityUnsubscribe = null, densityTournamentId = '';
  function densityDirty() { return !!Density && JSON.stringify(densityDraft) !== densitySaved; }
  function watchDensity(t) {
    var id = t && t.id || '';
    var editField = document.getElementById('edit-tournament-id');
    if (editField && String(editField.value || '') !== String(id)) id = '';
    if (id === densityTournamentId && (densityUnsubscribe || !window.FirestoreDB || typeof window.FirestoreDB.watchTvContentDensity !== 'function' || !id || String(id).startsWith('sb_'))) return;
    if (densityUnsubscribe) densityUnsubscribe();
    densityUnsubscribe = null; densityTournamentId = id;
    densityDraft = Density ? Density.defaults() : null;
    densitySaved = JSON.stringify(densityDraft); densityError = ''; densityReadError = false;
    if (!Density || !id || String(id).startsWith('sb_') || !window.FirestoreDB || typeof window.FirestoreDB.watchTvContentDensity !== 'function') return;
    densityUnsubscribe = window.FirestoreDB.watchTvContentDensity(id, function (value) {
      if (densityTournamentId !== id) return;
      try {
        var next = Density.normalize(value);
        if (!densityDirty()) densityDraft = next;
        densitySaved = JSON.stringify(next); densityError = ''; densityReadError = false;
      } catch (error) { densityError = 'A densidade salva está inválida. Revise antes de salvar.'; densityReadError = true; }
      if (mounted && mounted.isConnected) render();
    }, function (error) {
      if (densityTournamentId !== id) return;
      densityError = 'Não foi possível ler a densidade da TV. Tente novamente antes de salvar.';
      densityReadError = true;
      if (window._warn) window._warn('[tv-editor] densidade indisponível', error);
      if (mounted && mounted.isConnected) render();
    });
  }
  function withVenueLogo(t) {
    var own = typeof window._tourLogoSrc === 'function' ? window._tourLogoSrc(t) : t.logoUrl || t.logoData;
    return !own && venueLogo && venueLogoKey === String(t.id) + ':' + String(t.venuePlaceId || '')
      ? Object.assign({}, t, {logoUrl:venueLogo}) : t;
  }
  function requestVenueLogo(t) {
    var key = String(t && t.id || '') + ':' + String(t && t.venuePlaceId || '');
    if (key === venueLogoKey) return;
    venueLogoKey = key; venueLogo = '';
    if (!t || !t.venuePlaceId || typeof window._venueLogoByPlaceId !== 'function') {
      if (t && t.venuePlaceId) venueLogoKey = '';
      return;
    }
    Promise.resolve(window._venueLogoByPlaceId(t.venuePlaceId)).then(function (info) {
      if (venueLogoKey !== key) return;
      venueLogo = info && info.logoData || '';
      if (mounted && mounted.isConnected) render();
    }).catch(function () {});
  }
  function setResultPolicy(value, tournament) {
    resultExplicit = !!(tournament && Object.prototype.hasOwnProperty.call(tournament, 'tvResultVisibility')) || value !== undefined;
    var resolved = ResultPolicy.effective(value === undefined ? tournament || {} : {tvResultVisibility:value},
      !!(tournament && Core.isGroupVariant(tournament.tvLayout)));
    resultInvalid = !!resolved.error;
    resultConfig = resolved.value;
    resultBaseline = JSON.stringify(resultConfig);
    resultSavedExplicit = resultExplicit;
  }
  function resultChanged() {
    return resultExplicit && (!resultSavedExplicit || JSON.stringify(resultConfig) !== resultBaseline);
  }
  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function current() { return draft || Core.defaults(); }
  function bracketIds(layout) { return (layout.bracketBoxes || []).map(function (_, i) { return 'bracket-' + i; }); }
  function allIds(layout) { return Core.IDS.concat(bracketIds(layout)); }
  function getBox(layout, id) { return id.indexOf('bracket-') === 0 ? layout.bracketBoxes[Number(id.slice(8))] : layout.sections[id]; }
  function labelFor(layout, id) { return id.indexOf('bracket-') === 0 ? 'Eliminatórias · ' + getBox(layout, id).category : labels[id]; }
  function derivedLayout() {
    var t = window._editingTournament;
    var editField = document.getElementById('edit-tournament-id');
    if (editField && String(editField.value || '') !== String(t && t.id || '')) return null;
    if (!t || !t.id || typeof window._tvLiveBuildSnapshot !== 'function') return null;
    var games = [];
    try { games = typeof window._collectAllMatches === 'function' ? window._collectAllMatches(t) || [] : t.matches || []; }
    catch (error) { return null; }
    var seen = new Set(), previous = [];
    games.forEach(function (game) {
      if (!game || seen.has(game)) return;
      seen.add(game); previous.push({ game:game, had:Object.prototype.hasOwnProperty.call(game, '_gameNum'), value:game._gameNum });
    });
    try {
      var effective = window._tvLiveBuildSnapshot(withVenueLogo(t), Date.now(), {moveerOnAir:true});
      return effective && effective.tvLayout ? Core.normalize(effective.tvLayout) : null;
    } catch (error) { return null; }
    finally { previous.forEach(function (p) { if (p.had) p.game._gameNum = p.value; else delete p.game._gameNum; }); }
  }
  function setState(layout, savedScreens, origin) {
    var priorBaseline = savedBaseline, priorDefault = savedDefaultLayout;
    layoutIsSaved = !!layout;
    var base = layout ? Core.normalize(layout) : null;
    screens = savedScreens ? Core.normalizeScreens(savedScreens) : null;
    if (!screens) {
      if (!base) base = derivedLayout();
      derivedUnavailable = !base;
      screens = [{ phaseIndex: 0, layout: base || Core.defaults() }];
    } else derivedUnavailable = false;
    // tvLayout é a tela principal do torneio. Uma tela extra nunca a substitui.
    if (layout) screens[0].layout = base;
    activePhase = screens[0].phaseIndex;
    draft = screens[0].layout;
    touched = origin === 'user';
    forceLayoutSave = origin === 'user' ? true : false;
    forceMainSave = origin === 'user' ? forceMainSave || !!layout : false;
    savedBaseline = origin === 'user' && priorBaseline ? priorBaseline : JSON.stringify(screens);
    savedDefaultLayout = origin === 'user' && priorDefault ? priorDefault : JSON.stringify(screens[0].layout);
    activeLiveScreen = savedActiveLiveScreen = null;
  }
  var rotation, savedRotation, rotationLocked = false, artwork = new Map(), rotationNotice = '';
  function resetRotation(value, id) {
    artwork.forEach(function (_, url) { URL.revokeObjectURL(url); });
    artwork = new Map();
    rotationLocked = false;
    try { rotation = Core.normalizeRotation(value, id, value) || Core.rotationDefaults(); }
    catch (error) { rotationLocked = true; rotation = value; }
    savedRotation = JSON.stringify(rotation);
    rotationNotice = '';
  }
  function rotationChanged() { return !rotationLocked && !!rotation && JSON.stringify(rotation) !== savedRotation; }
  function prepareRotation() {
    if (!rotationChanged()) return null;
    // O retry conserva os arquivos selecionados e os uploads já confirmados.
    var captured = JSON.parse(JSON.stringify(rotation)), files = new Map(artwork);
    var original = window._editingTournament && window._editingTournament.tvRotation;
    var switchingToScreen = ['court','group'].includes(JSON.parse(savedRotation).placement) && !captured.placement;
    return async function (id) {
      var resolved = JSON.parse(JSON.stringify(captured));
      for (var slide of resolved.slides) {
        for (var index = 0; index < slide.assets.length; index++) {
          var entry = files.get(slide.assets[index]);
          if (!entry) continue;
          if (!entry.upload || entry.tournamentId !== id) {
            entry.tournamentId = id;
            entry.upload = (async function (file) {
              var data = await new Promise(function (resolve, reject) {
                var reader = new FileReader();
                reader.onload = function () { resolve(reader.result); };
                reader.onerror = function () { reject(new Error('Falha ao ler a imagem.')); };
                reader.readAsDataURL(file);
              });
              return window._subirImagemTorneio(id, 'tvArt', data);
            })(entry.file);
          }
          try { slide.assets[index] = await entry.upload; }
          catch (error) { entry.upload = null; throw error; }
        }
      }
      var canonical = Core.normalizeRotation(resolved, id, original);
      if (switchingToScreen) canonical.placement = 'screen'; // intenção explícita no pedido, omitida pelo servidor no documento
      return canonical;
    };
  }
  function paintRotation(host) {
    var panel = host.querySelector('[data-tv-rotation]');
    if (!panel) return;
    panel.disabled = rotationLocked;
    if (rotationLocked) {
      panel.innerHTML = '<legend>Patrocinadores</legend><p role="status">Atualize o aplicativo para editar esta configuração de patrocinadores.</p>';
      panel.oninput = panel.onchange = panel.onclick = null;
      return;
    }
    var byCourt = rotation.placement === 'court', byGroup = rotation.placement === 'group';
    var moveerFinals = String(window._editingTournament && window._editingTournament.id) === 'tour_1795032904592_b767e74d477070775d1086045c6bfe12';
    var sequence = ['1'];
    rotation.slides.forEach(function (_, i) {
      if (i && rotation.mode === 'interleaved') sequence.push('1');
      sequence.push(String(i + 2));
    });
    function button(action, label, disabled) {
      return '<button type="button" class="btn btn-secondary" data-rotation-action="' + action + '"' +
        (disabled ? ' disabled' : '') + '>' + label + '</button>';
    }
    function seconds(key, val, label) {
      return '<label>' + label + ' <input data-rotation-seconds="' + key + '" type="number" min="1" max="3600" required value="' + val + '" style="width:5.5em"> s</label>';
    }
    var preview = '<span aria-label="Sequência de exibição">' + sequence.join(' → ') + (sequence.length > 1 ? ' → 1…' : '') + '</span>';
    if (byCourt) {
      var images = rotation.slides.flatMap(function (slide) { return slide.assets; });
      var courts = (snapshot && snapshot.courts || []).map(function (card) { return card.name; });
      if (!courts.length) courts = ['Quadra 1','Quadra 2'];
      var sample = images.length ? Array.from({length:Math.min(3,Math.max(courts.length,images.length))}, function (_, i) {
        return '<span style="display:inline-flex;align-items:center;gap:.4em">' + esc(courts[i % courts.length]) +
          ' <img alt="Arte ' + (i % images.length + 1) + '" src="' + esc(images[i % images.length]) + '" style="width:3em;height:2em;object-fit:contain"></span>';
      }).join(rotation.mode === 'interleaved' ? ' → Placar → ' : ' → ') : 'Adicione imagens para visualizar a sequência.';
      preview = '<div data-rotation-court-preview aria-label="Prévia da sequência por quadra">' + sample + '</div>';
    }
    panel.innerHTML = '<legend>Patrocinadores</legend>' +
      (moveerFinals ? '<div style="padding:.7rem;margin:.4rem 0 .8rem;border:1px solid #64748b;border-radius:8px">' +
        '<label for="tv-moveer-sponsor-speed" style="display:block;font-weight:700">Velocidade dos patrocinadores na tela No ar</label>' +
        '<div style="display:flex;gap:.7rem;align-items:center;flex-wrap:wrap"><span>Mais rápida</span>' +
        '<input id="tv-moveer-sponsor-speed" data-moveer-sponsor-speed type="range" min="8" max="90" step="1" value="' + rotation.mainDurationSeconds + '" style="flex:1;min-width:12rem" aria-label="Velocidade dos patrocinadores">' +
        '<span>Mais lenta</span><output data-moveer-sponsor-speed-output>' + rotation.mainDurationSeconds + ' s</output></div>' +
        '<small>Com sete espaços, as marcas ficam fixas. Ao ocupar uma quadra, a classificação alterna a cada ' +
        Number((rotation.mainDurationSeconds / 2).toFixed(1)) + ' s; com menos espaços, a troca acelera.</small></div>' : '') +
      '<div class="toggle-row"><span>Alternar placar e patrocinadores</span>' +
      '<label class="toggle-switch"><input type="checkbox" role="switch" aria-label="Alternar placar e patrocinadores" data-rotation-enabled' +
      (rotation.enabled ? ' checked' : '') + '><span class="toggle-slider"></span></label></div>' +
      '<div style="display:flex;gap:1em;align-items:center;flex-wrap:wrap;margin:.7em 0">' +
      '<label>Exibição <select data-rotation-placement><option value="screen">Tela inteira</option><option value="court"' +
      (byCourt ? ' selected' : '') + '>Uma quadra por vez</option><option value="group"' +
      (byGroup ? ' selected' : '') + '>Classificação e quadras livres</option></select></label>' +
      (byGroup ? '' : seconds('main', rotation.mainDurationSeconds, byCourt ? 'Tempo do placar' : 'Tela 1 · Placar')) + '<label>Ordem <select data-rotation-mode><option value="sequential">Em sequência</option>' +
      '<option value="interleaved"' + (rotation.mode === 'interleaved' ? ' selected' : '') + '>Placar entre patrocinadores</option></select></label>' +
      preview + '</div>' +
      rotation.slides.map(function (slide, i) {
        var columns = Math.ceil(Math.sqrt(slide.assets.length || 1));
        return '<fieldset data-rotation-slide="' + i + '" style="min-width:0;margin:.6rem 0"><legend>Tela ' + (i + 2) + '</legend>' +
          '<div style="display:flex;gap:.6em;align-items:center;flex-wrap:wrap"><label>Nome <input data-rotation-name maxlength="80" value="' + esc(slide.name) + '"></label>' +
          seconds(i, slide.durationSeconds, byCourt ? 'Duração de cada imagem' : 'Duração') +
          (byGroup ? '<label>Local <select data-rotation-target><option value="standing"' + (slide.target === 'standing' ? ' selected' : '') + '>Sexta classificação</option><option value="idleCourt"' + (slide.target === 'idleCourt' ? ' selected' : '') + '>Quadras livres</option></select></label>' : '') +
          button('up','Mover para cima',i === 0) + button('down','Mover para baixo',i + 1 === rotation.slides.length) +
          button('remove','Excluir tela') + '</div>' +
          (slide.assets.length ? '<div aria-label="Prévia da tela ' + (i+2) + '" style="display:grid;width:min(100%,30rem);aspect-ratio:16/9;background:#080c14;margin:.6em 0;grid-template-columns:repeat(' +
            columns + ',minmax(0,1fr));grid-auto-rows:minmax(0,1fr)">' + slide.assets.map(function (url,index) {
              return '<div style="position:relative;min-height:0"><img alt="Arte ' + (index + 1) + '" src="' + esc(url) +
                '" style="width:100%;height:100%;object-fit:contain"><button type="button" class="btn btn-secondary" data-rotation-asset="' + index +
                '" aria-label="Retirar arte ' + (index + 1) + '" style="position:absolute;right:0;top:0">×</button></div>';
            }).join('') + '</div>' : '') +
          '<label>Adicionar imagens <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" data-rotation-files' +
          (slide.assets.length >= 12 ? ' disabled' : '') + '></label></fieldset>';
      }).join('') + button('add','+ Tela de patrocinadores', rotation.slides.length >= 12) +
      '<p role="status" aria-live="polite" style="margin:.4em 0">' + esc(rotationNotice) + '</p>';
    function slideIndex(target) {
      var field = target.closest('[data-rotation-slide]');
      return field ? Number(field.dataset.rotationSlide) : -1;
    }
    function forget(url) {
      if (artwork.has(url)) { URL.revokeObjectURL(url); artwork.delete(url); }
    }
    panel.oninput = function (event) {
      var input = event.target, slide = rotation.slides[slideIndex(input)];
      if (input.hasAttribute('data-moveer-sponsor-speed')) {
        rotation.mainDurationSeconds = input.valueAsNumber;
        var output = panel.querySelector('[data-moveer-sponsor-speed-output]');
        if (output) output.textContent = rotation.mainDurationSeconds + ' s';
        var explanation = input.closest('div').nextElementSibling;
        if (explanation) explanation.textContent = 'Com sete espaços, as marcas ficam fixas. Ao ocupar uma quadra, a classificação alterna a cada ' +
          Number((rotation.mainDurationSeconds / 2).toFixed(1)) + ' s; com menos espaços, a troca acelera.';
        return;
      }
      if (input.hasAttribute('data-rotation-name')) slide.name = input.value;
      if (input.hasAttribute('data-rotation-seconds')) {
        if (slide) slide.durationSeconds = input.valueAsNumber;
        else rotation.mainDurationSeconds = input.valueAsNumber;
      }
    };
    panel.onchange = function (event) {
      var input = event.target, slide = rotation.slides[slideIndex(input)];
      if (input.hasAttribute('data-rotation-enabled')) rotation.enabled = input.checked;
      else if (input.hasAttribute('data-rotation-placement')) {
        if (input.value === 'court' || input.value === 'group') rotation.placement = input.value;
        else delete rotation.placement;
        rotation.slides.forEach(function (item) {
          if (input.value === 'group') item.target = item.target || 'standing';
          else delete item.target;
        });
      }
      else if (input.hasAttribute('data-rotation-target')) slide.target = input.value;
      else if (input.hasAttribute('data-rotation-mode')) rotation.mode = input.value;
      else if (input.hasAttribute('data-rotation-files')) {
        var selected = Array.from(input.files);
        rotationNotice = '';
        if (selected.length + slide.assets.length > 12) rotationNotice = 'Escolha até 12 imagens por tela.';
        else if (selected.some(function (file) { return !/^image\/(jpeg|png|webp|gif)$/.test(file.type) || !file.size || file.size >= 5 * 1024 * 1024; }))
          rotationNotice = 'Escolha arquivos JPG, PNG, WebP ou GIF com menos de 5 MB.';
        else selected.forEach(function (file) {
          var url = URL.createObjectURL(file);
          artwork.set(url, { file:file }); slide.assets.push(url);
        });
      } else return;
      paintRotation(host);
    };
    panel.onclick = function (event) {
      var target = event.target.closest('button');
      if (!target) return;
      var i = slideIndex(target), action = target.dataset.rotationAction;
      if (action === 'add' && rotation.slides.length < 12) {
        var nextSlide = { id:Array.from(crypto.getRandomValues(new Uint32Array(4)), function (n) { return n.toString(16).padStart(8,'0'); }).join(''), name:'', durationSeconds:10, assets:[] };
        if (rotation.placement === 'group') nextSlide.target = 'standing';
        rotation.slides.push(nextSlide);
      } else if (action === 'remove') rotation.slides.splice(i,1)[0].assets.forEach(forget);
      else if (action === 'up' || action === 'down') {
        var next = i + (action === 'up' ? -1 : 1);
        if (next < 0 || next >= rotation.slides.length) return;
        rotation.slides.splice(next, 0, rotation.slides.splice(i, 1)[0]);
      } else if (target.hasAttribute('data-rotation-asset')) forget(rotation.slides[i].assets.splice(Number(target.dataset.rotationAsset),1)[0]);
      else return;
      rotationNotice = ''; paintRotation(host);
    };
  }
  function phaseNames() {
    var phases = window._editingTournament && window._editingTournament.phases || [];
    try {
      var cfg = typeof window._f2GetConfig === 'function' ? window._f2GetConfig() : null;
      if (cfg && window.FORMAT2 && typeof window.FORMAT2.compileToPhases === 'function')
        phases = window.FORMAT2.compileToPhases(cfg, { categories:
          (typeof window._getCreateFormCategoryData === 'function' && (window._getCreateFormCategoryData() || {}).combinedCategories) ||
          (window._editingTournament && window._editingTournament.combinedCategories) || [] }).phases || phases;
    } catch (e) { /* o formato ainda pode estar sendo editado */ }
    return phases.map(function (phase, i) {
      var display = window._openingPhaseDisplayName && window._openingPhaseDisplayName({phases:phases}, i, 'Fase ' + (i + 1));
      return String(display || phase && phase.name || 'Fase ' + (i + 1));
    });
  }
  function sourceChoices(t, snapshotData) {
    if (snapshotData) return { matches: snapshotData.matchChoices || [], lines: snapshotData.lineChoices || [] };
    var matches = [];
    try { matches = typeof window._collectAllMatches === 'function' ? window._collectAllMatches(t) || [] : t && t.matches || []; }
    catch (e) { matches = t && t.matches || []; }
    var available = matches.filter(function (m) { return m && m.id && !m.isBye && !m.isSitOut; });
    var lines = Array.from(new Set(available.map(function (m) { return String(m.bracket || 'main'); })));
    return {
      matches: available.map(function (m) { return { id: String(m.id), label: 'JOGO ' +
        (m._gameNum || m.scheduledGameNumber || m.matchNumber || '') + ' · ' +
        String(m.bracket || m.category || '') + (m.isThirdPlace ? ' · 3º lugar' : '') }; }),
      lines: lines.map(function (key) { return { key: key, label: key === 'gold' ? 'Ouro' : key === 'silver' ? 'Prata' : key === 'main' ? 'Principal' : key }; })
    };
  }
  function previewSnapshot(layout) {
    var t = window._editingTournament;
    var editField = document.getElementById('edit-tournament-id');
    if (editField && String(editField.value || '') !== String(t && t.id || '')) return null;
    if (!t || !t.id || typeof window._tvLivePreviewDocument !== 'function' ||
        typeof window._tvLiveIsComplete !== 'function' || typeof window._tvLiveBuildSnapshot !== 'function' ||
        !window._tvLiveIsComplete(t)) return null;
    var games = [];
    try { games = typeof window._collectAllMatches === 'function' ? window._collectAllMatches(t) || [] : t.matches || []; }
    catch (e) { return null; }
    if (!games.length) return null;
    // _assignGlobalGameNumbers escreve _gameNum em objetos compartilhados.
    // O editor restaura cada valor, inclusive a ausência da propriedade.
    var seen = new Set(), previous = [];
    games.forEach(function (game) {
      if (!game || seen.has(game)) return;
      seen.add(game);
      previous.push({ game: game, had: Object.prototype.hasOwnProperty.call(game, '_gameNum'), value: game._gameNum });
    });
    var field = function (id, fallback) { var el = document.getElementById(id); return el ? el.value : fallback; };
    var currentEdit = Object.assign({}, t, {
      coverColor: field('tourn-cover-color', t.coverColor),
      coverGradientColor: field('tourn-cover-gradient-color', t.coverGradientColor),
      coverGradientAngle: field('tourn-cover-gradient-angle', t.coverGradientAngle),
      coverGradientBalance: field('tourn-cover-gradient-balance', t.coverGradientBalance),
      coverGradientBlend: field('tourn-cover-gradient-blend', t.coverGradientBlend),
      coverGradientEnabled: (document.getElementById('tourn-cover-gradient-enabled') || {}).checked ?? t.coverGradientEnabled,
      titleColor: field('tourn-title-color', t.titleColor),
      logoUrl: field('tourn-logo-data', t.logoUrl || t.logoData), logoData: field('tourn-logo-data', t.logoData) });
    if (touched) {
      currentEdit.tvScreens = Core.normalizeScreens(screens);
      currentEdit.tvLayout = Core.normalize(screens[0].layout);
      currentEdit.tvActiveScreen = screens.findIndex(function (screen) { return screen.phaseIndex === activePhase; });
    } else if (screens.length > 1) {
      currentEdit.tvActiveScreen = screens.findIndex(function (screen) { return screen.phaseIndex === activePhase; });
    }
    if (resultExplicit) currentEdit.tvResultVisibility = resultConfig;
    try { return window._tvLiveBuildSnapshot(withVenueLogo(currentEdit), Date.now(), {moveerOnAir:true,contentDensity:densityDraft}); }
    catch (e) { if (window._warn) window._warn('Prévia da TV indisponível', e); return null; }
    finally { previous.forEach(function (p) { if (p.had) p.game._gameNum = p.value; else delete p.game._gameNum; }); }
  }
  function fitPreview(doc, section) {
    if (!doc || !doc.defaultView) return;
    if (typeof window._tvFitStandingNames === 'function') window._tvFitStandingNames(doc);
    var root = section || doc;
    root.querySelectorAll('.tv-team-tag,.tv-result-team,.tv-score').forEach(function (el) {
      el.style.fontSize = '';
      var box = el.closest('.tv-side,.tv-result-side');
      if (!box || !box.clientHeight || !el.clientHeight) return;
      var size = parseFloat(doc.defaultView.getComputedStyle(el).fontSize) || 12;
      var min = el.classList.contains('tv-score') ? 12 : 7;
      while (el.scrollHeight > el.clientHeight + 1 && size > min) {
        size = Math.max(min, size - .5); el.style.fontSize = size + 'px';
      }
    });
    root.querySelectorAll('.tv-upcoming .tv-result-players').forEach(function (box) {
      var names = box.querySelectorAll('span');
      names.forEach(function (el) { el.style.fontSize = ''; });
      if (!box.clientHeight || !names.length) return;
      var size = parseFloat(doc.defaultView.getComputedStyle(names[0]).fontSize) || 12;
      while (box.scrollHeight > box.clientHeight + 1 && size > 10) {
        size = Math.max(10, size - .5);
        names.forEach(function (el) { el.style.fontSize = size + 'px'; });
      }
    });
    if (typeof window._tvFitSeriesNames === 'function') window._tvFitSeriesNames(doc);
  }
  function scale(host) {
    var canvas = host.querySelector('[data-tv-canvas]'), frame = host.querySelector('[data-tv-frame]');
    if (canvas && frame) frame.style.transform = 'scale(' + (canvas.clientWidth / 1280) + ')';
  }
  function boxHtml(id, b, label) {
    var handles = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(function (edge) {
      var style = { n:'top:-5px;left:16px;right:16px;height:10px;cursor:ns-resize',
        s:'bottom:-5px;left:16px;right:16px;height:10px;cursor:ns-resize',
        e:'right:-5px;top:16px;bottom:16px;width:10px;cursor:ew-resize',
        w:'left:-5px;top:16px;bottom:16px;width:10px;cursor:ew-resize',
        ne:'right:-7px;top:-7px;width:16px;height:16px;cursor:nesw-resize',
        nw:'left:-7px;top:-7px;width:16px;height:16px;cursor:nwse-resize',
        se:'right:-7px;bottom:-7px;width:16px;height:16px;cursor:nwse-resize',
        sw:'left:-7px;bottom:-7px;width:16px;height:16px;cursor:nesw-resize' }[edge];
      return '<span data-tv-resize="' + edge + '" role="button" aria-label="Redimensionar ' + esc(label) + ' pela borda ' + edge + '" title="Arraste esta borda" style="position:absolute;z-index:4;touch-action:none;' + style + '"></span>';
    }).join('');
    return '<div data-tv-box="' + id + '" role="group" tabindex="0" aria-label="' + esc(label) + '" style="position:absolute;z-index:' + (id === 'qr' ? 5 : 2) + ';left:' + b.x + '%;top:' + b.y + '%;width:' + b.w + '%;height:' + b.h + '%;border:2px solid #67e8f9;border-radius:5px;cursor:move;touch-action:none;box-shadow:inset 0 0 0 1px #06121a88">' +
      '<span style="position:absolute;top:0;left:0;max-width:calc(100% - 29px);padding:2px 6px;background:#06121ae6;color:#fff;font-size:11px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(label) + '</span>' +
      (id === 'qr' ? '' : '<button type="button" data-tv-remove="' + id + '" aria-label="Remover ' + esc(label) + '" title="Remover ' + esc(label) + '" style="position:absolute;right:0;top:0;z-index:3;width:26px;height:26px;background:#991b1b;color:#fff;border:1px solid #fff;border-radius:0 3px 0 5px;font-size:18px;line-height:20px;cursor:pointer">×</button>') +
      handles + '</div>';
  }
  function render() {
    var host = document.getElementById('tv-layout-editor');
    if (!host) return;
    requestVenueLogo(window._editingTournament);
    watchDensity(window._editingTournament);
    if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
    if (!screens) setState(null, null);
    var selected = screens.find(function (screen) { return screen.phaseIndex === activePhase; }) || screens[0];
    draft = selected.layout;
    var layout = draft;
    var names = phaseNames();
    var categoryData = typeof window._getCreateFormCategoryData === 'function' ? window._getCreateFormCategoryData() : null;
    var categories = (categoryData && categoryData.combinedCategories) || (window._editingTournament && window._editingTournament.combinedCategories) || [];
    categories = Array.from(new Set(categories.filter(function (value) { return typeof value === 'string' && value.length; })));
    var hiddenRows = resultConfig && resultConfig.hidden || [];
    var rowChoices = [];
    for (var phaseIndex = 0; phaseIndex < Math.min(12, Math.max(names.length, 1)); phaseIndex++)
      categories.forEach(function (category) { rowChoices.push({phaseIndex:phaseIndex,category:category}); });
    var orphanRows = hiddenRows.filter(function (row) { return !rowChoices.some(function (choice) {
      return choice.phaseIndex === row.phaseIndex && choice.category === row.category;
    }); });
    var resultControls = resultInvalid ? '<p role="alert">Seleção de resultados inválida. Escolha restaurar para revisar a TV.</p>' :
      '<p style="font-size:.8rem;color:var(--text-muted)">A seleção muda somente o painel “Últimos resultados” da TV. Os placares e a classificação continuam válidos.</p>' +
      (rowChoices.length ? rowChoices.map(function (row) { var hidden = hiddenRows.some(function (item) { return item.phaseIndex === row.phaseIndex && item.category === row.category; });
        return '<label style="display:inline-flex;align-items:center;gap:.3rem;margin:.25rem .7rem .25rem 0"><input type="checkbox" data-tv-result-phase="' + row.phaseIndex + '" data-tv-result-category="' + esc(row.category) + '"' + (hidden ? '' : ' checked') + '> ' + esc(names[row.phaseIndex] || 'Fase ' + (row.phaseIndex + 1)) + ' · ' + esc(row.category) + '</label>';
      }).join('') : '<p>Defina as categorias e fases para escolher os resultados.</p>') +
      (orphanRows.length ? '<p role="status">Exclusões de categorias que não estão mais na configuração:</p>' + orphanRows.map(function (row) {
        return '<label style="display:inline-flex;align-items:center;gap:.3rem;margin:.25rem .7rem .25rem 0"><input type="checkbox" data-tv-result-orphan="1" data-tv-result-phase="' + row.phaseIndex + '" data-tv-result-category="' + esc(row.category) + '"> ' + esc(names[row.phaseIndex] || 'Fase ' + (row.phaseIndex + 1)) + ' · ' + esc(row.category) + '</label>';
      }).join('') : '');
    var occupied = new Set(screens.map(function (screen) { return screen.phaseIndex; }));
    var count = Math.min(12, Math.max(names.length, activePhase + 1, screens.length + 1));
    var phaseOptions = Array.from({ length: count }, function (_, i) {
      return '<option value="' + i + '"' + (i === activePhase ? ' selected' : '') + (occupied.has(i) && i !== activePhase ? ' disabled' : '') + '>' + esc(names[i] || 'Fase ' + (i + 1)) + '</option>';
    }).join('');
    snapshot = previewSnapshot(layout);
    var availableBrackets = (snapshot && snapshot.brackets || []).filter(function (part) {
      return !(layout.bracketBoxes || []).some(function (b) { return b.category === part.category; });
    });
    var choicesByKind = sourceChoices(window._editingTournament, snapshot);
    var documentHtml = snapshot ? window._tvLivePreviewDocument(snapshot) : '';
    var densityId = String(window._editingTournament && window._editingTournament.id || '');
    var editField = document.getElementById('edit-tournament-id');
    if (editField && String(editField.value || '') !== densityId) densityId = '';
    var densityAvailable = /^tour_[0-9]{13}_[a-f0-9]{32}$/.test(densityId);
    var visible = allIds(layout).filter(function (id) { return getBox(layout, id).visible; });
    var removed = allIds(layout).filter(function (id) { return !getBox(layout, id).visible; });
    host.innerHTML = '<div style="border-top:1px solid #475569;padding-top:1rem;color:var(--text-main)">' +
      '<h3 style="margin:0 0 .4rem">📺 Tela No ar</h3>' +
      '<p style="font-size:.8rem;color:var(--text-muted)">Arraste o interior para mover. Arraste qualquer borda para mudar um eixo ou um canto para mudar os dois. O QR permanece visível. Salve a tela mesmo com o torneio em andamento.</p>' +
      '<div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin:.6rem 0 .8rem"><label>Tela <select data-tv-screen-list aria-label="Selecionar tela No ar">' +
      screens.map(function (screen, i) { return '<option value="' + screen.phaseIndex + '"' + (screen.phaseIndex === activePhase ? ' selected' : '') + '>' + (i === 0 ? 'Tela principal · padrão' : 'Tela ' + (i + 1) + ' · ' + esc(names[screen.phaseIndex] || 'Fase ' + (screen.phaseIndex + 1))) + (i === activeLiveScreen ? ' · no ar' : '') + '</option>'; }).join('') +
      '</select></label><label>Usar na fase <select data-tv-phase aria-label="Fase desta tela">' + phaseOptions + '</select></label>' +
      '<button type="button" data-tv-add-screen class="btn btn-secondary"' + (screens.length >= 12 ? ' disabled' : '') + '>+ Nova tela</button>' +
      '<button type="button" data-tv-show-screen class="btn btn-secondary">Mostrar esta tela agora</button>' +
      (screens.length > 1 && selected !== screens[0] ? '<button type="button" data-tv-delete-screen class="btn btn-secondary">Excluir esta tela</button>' : '') + '</div>' +
      '<div style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap;margin-bottom:.6rem"><button type="button" data-tv-finals-preset class="btn btn-secondary">Final Ouro e Prata</button><button type="button" data-tv-qr-bottom class="btn btn-secondary">Alinhar QR embaixo</button><label>Fundo <select data-tv-background-mode aria-label="Origem das cores da tela"><option value="tournament"' + (layout.backgroundMode === 'tournament' ? ' selected' : '') + '>Cores do torneio</option><option value="custom"' + (layout.backgroundMode === 'custom' ? ' selected' : '') + '>Cor manual</option></select></label>' +
      '<label data-tv-manual-color' + (layout.backgroundMode === 'custom' ? '' : ' hidden') + '>Cor <input data-tv-background type="color" value="' + esc(layout.background) + '"></label>' +
      (!layout.sections.logo.visible ? '<button type="button" data-tv-add-logo class="btn btn-secondary">+ Colocar logo</button>' :
        '<label>Logo esquerda <input data-tv-logo-position="x" type="number" min="0" max="' + (100 - layout.sections.logo.w) + '" step="0.1" value="' + layout.sections.logo.x + '" style="width:5rem">%</label><label>Topo <input data-tv-logo-position="y" type="number" min="0" max="' + (100 - layout.sections.logo.h) + '" step="0.1" value="' + layout.sections.logo.y + '" style="width:5rem">%</label><label>Largura <input data-tv-logo-size="w" type="number" min="5" max="100" step="0.1" value="' + layout.sections.logo.w + '" style="width:5rem">%</label><label>Altura <input data-tv-logo-size="h" type="number" min="5" max="100" step="0.1" value="' + layout.sections.logo.h + '" style="width:5rem">%</label>') + '</div>' +
      '<div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.6rem">' +
      Core.IDS.filter(function (id) { return /^live[1-4]$|^standing[1-4]$/.test(id) && layout.sections[id].visible; }).map(function (id) {
        var choices = id.indexOf('live') === 0 ? choicesByKind.matches : choicesByKind.lines;
        var source = layout.sections[id].source || '';
        return '<label style="font-size:.8rem">' + labels[id] + ' <select data-tv-source="' + id + '" aria-label="' + labels[id] + '" style="max-width:12rem"><option value="">Selecionar...</option>' +
          choices.map(function (choice) { var value = choice.id || choice.key; return '<option value="' + esc(value) + '"' + (source === value ? ' selected' : '') + '>' + esc(choice.label) + '</option>'; }).join('') + '</select></label>';
      }).join('') + '</div>' +
      '<div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin:.4rem 0 .7rem"><strong>Eliminatórias por categoria</strong>' +
      (availableBrackets.length ? availableBrackets.map(function (part) {
        return '<button type="button" data-tv-add-bracket-button="' + esc(part.category) + '" class="btn btn-secondary">+ Chave ' + esc(part.category) + '</button>';
      }).join('') : '<span style="color:var(--text-muted)">Todas as chaves disponíveis já estão na tela</span>') + '</div>' +
      '<div class="tv-editor-models"><label>Modelo de página <select data-tv-template-list aria-label="Modelos de TV"><option value="">Escolha um modelo</option></select></label><button type="button" data-tv-load-template class="btn btn-secondary">Usar modelo</button><button type="button" data-tv-delete-template class="btn btn-secondary">Excluir modelo salvo</button></div>' +
      (Density ? '<fieldset class="tv-editor-density"><legend>Quantidade e tamanho por seção</legend><div class="tv-editor-density-controls">' + Density.KEYS.map(function (key) {
        var label = {courts:'Em quadra',rankings:'Classificação',results:'Últimos resultados',upcoming:'Próximos jogos'}[key];
        return '<label>' + label + ' <select data-tv-density="' + key + '" aria-label="Densidade de ' + label + '"' + (densityAvailable ? '' : ' disabled') + '>' + Density.VALUES.map(function (value) {
          return '<option value="' + value + '"' + (densityDraft[key] === value ? ' selected' : '') + '>' + ({compact:'Mais itens',normal:'Padrão',large:'Itens maiores'}[value]) + '</option>';
        }).join('') + '</select></label>';
      }).join('') + '</div>' + (!densityAvailable ? '<p>Salve o torneio real antes de ajustar a densidade da TV.</p>' :
        '<button type="button" data-tv-save-density class="btn btn-primary"' + (!densityDirty() || densityReadError ? ' disabled' : '') + '>Salvar tamanho e quantidade</button>') +
        (densityError ? '<p role="alert">' + esc(densityError) + (densityReadError ? ' <button type="button" data-tv-retry-density class="btn btn-secondary">Ler novamente</button>' : '') + '</p>' : '') + '</fieldset>' : '') +
      '<div data-tv-canvas aria-label="Prévia da tela No ar" style="position:relative;width:100%;aspect-ratio:16/9;background:' + esc(layout.backgroundMode === 'custom' ? layout.background : (snapshot && snapshot.theme && snapshot.theme.background || '#060d1a')) + ';border:2px solid #818cf8;border-radius:8px;overflow:hidden;touch-action:none;user-select:none">' +
      (documentHtml ? '<iframe data-tv-frame title="Prévia com dados do torneio" sandbox="allow-same-origin" tabindex="-1" style="position:absolute;left:0;top:0;width:1280px;height:720px;border:0;transform-origin:top left;pointer-events:none"></iframe>' :
        '<div data-tv-empty style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:1rem;text-align:center;color:#cbd5e1;font-size:.9rem">Salve e configure os jogos do torneio para visualizar os dados reais nesta prévia.</div>') +
      '<div data-tv-guide-x style="position:absolute;z-index:30;top:0;bottom:0;width:2px;background:#fbbf24;pointer-events:none;display:none"></div>' +
      '<div data-tv-guide-x-end style="position:absolute;z-index:30;top:0;bottom:0;width:2px;background:#fbbf24;pointer-events:none;display:none"></div>' +
      '<div data-tv-guide-y style="position:absolute;z-index:30;left:0;right:0;height:2px;background:#fbbf24;pointer-events:none;display:none"></div>' +
      '<div data-tv-guide-y-end style="position:absolute;z-index:30;left:0;right:0;height:2px;background:#fbbf24;pointer-events:none;display:none"></div>' +
      visible.map(function (id) { return boxHtml(id, getBox(layout, id), labelFor(layout, id)); }).join('') + '</div>' +
      '<div data-tv-removed style="margin:.8rem 0"><strong style="font-size:.8rem">Seções retiradas</strong><div style="display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.35rem">' +
      (removed.length ? removed.map(function (id) { return '<button type="button" data-tv-restore="' + id + '" class="btn btn-secondary" style="font-size:.8rem">+ ' + esc(labelFor(layout, id)) + '</button>'; }).join('') :
        '<span style="font-size:.8rem;color:var(--text-muted)">Nenhuma</span>') + '</div></div>' +
      '<fieldset style="border:1px solid #475569;border-radius:8px"><legend>Informações nos cards em quadra</legend><div style="display:flex;flex-wrap:wrap;gap:.7rem;font-size:.8rem">' +
      Core.CARD_IDS.map(function (id) { return '<label><input type="checkbox" data-tv-card="' + id + '" ' + (layout.card[id] ? 'checked' : '') + '> ' + cardLabels[id] + '</label>'; }).join('') + '</div></fieldset>' +
      '<fieldset data-tv-rotation style="min-width:0;border:1px solid #475569;border-radius:8px;margin:.8rem 0"></fieldset>' +
      '<details data-tv-result-policy class="sp-disclosure" style="border:1px solid #475569;border-radius:8px;padding:.7rem;margin:.8rem 0"' + (resultPanelOpen ? ' open' : '') + '><summary>Últimos resultados: ' + (resultInvalid ? 'revisar configuração' : hiddenRows.length ? hiddenRows.length + ' seleção(ões) oculta(s)' : 'todos') + '</summary><div style="margin-top:.6rem">' + resultControls + '<div><button type="button" data-tv-result-reset class="btn btn-secondary">Mostrar todos os resultados</button></div></div></details>' +
      '<div style="display:flex;gap:.5rem;flex-wrap:wrap;margin:.8rem 0"><button type="button" data-tv-save-live class="btn btn-primary">Salvar tela No ar</button><button type="button" data-tv-default class="btn btn-secondary">Restaurar padrão</button><button type="button" data-tv-save-template class="btn btn-primary"' + (derivedUnavailable ? ' disabled title="Prévia indisponível"' : '') + '>Salvar modelo de TV</button></div></div>';
    if (rotation === undefined) resetRotation(null);
    paintRotation(host);
    var resultPanel = host.querySelector('[data-tv-result-policy]');
    resultPanel.ontoggle = function () { resultPanelOpen = resultPanel.open; };
    resultPanel.querySelectorAll('[data-tv-result-phase]').forEach(function (input) { input.onchange = function () {
      var row = {phaseIndex:Number(input.dataset.tvResultPhase),category:input.dataset.tvResultCategory};
      var next = (resultConfig || ResultPolicy.empty()).hidden.filter(function (item) { return item.phaseIndex !== row.phaseIndex || item.category !== row.category; });
      if (!input.checked) next.push(row);
      try { resultConfig = ResultPolicy.normalize({version:1,hidden:next}); }
      catch (error) { input.checked = !input.checked; if (window.showNotification) window.showNotification('Limite da seleção da TV', error.message, 'warning'); return; }
      resultExplicit = true; resultInvalid = false; resultPanelOpen = true; render();
    }; });
    resultPanel.querySelector('[data-tv-result-reset]').onclick = function () {
      resultConfig = ResultPolicy.empty(); resultExplicit = true; resultInvalid = false; resultPanelOpen = true; render();
    };
    var frame = host.querySelector('[data-tv-frame]');
    if (frame) {
      frame.onload = function () { scale(host); fitPreview(frame.contentDocument); };
      frame.srcdoc = documentHtml; scale(host);
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(function () { scale(host); });
        resizeObserver.observe(host.querySelector('[data-tv-canvas]'));
      }
    }
    host.querySelector('[data-tv-background-mode]').onchange = function (event) {
      layout.backgroundMode = event.target.value; touched = true; render();
    };
    host.querySelectorAll('[data-tv-density]').forEach(function (select) { select.onchange = function () {
      densityDraft = Object.assign({}, densityDraft, { [select.dataset.tvDensity]:select.value }); render();
    }; });
    var saveDensity = host.querySelector('[data-tv-save-density]');
    var retryDensity = host.querySelector('[data-tv-retry-density]');
    if (retryDensity) retryDensity.onclick = function () { densityTournamentId = ''; watchDensity(window._editingTournament); render(); };
    if (saveDensity) saveDensity.onclick = async function () {
      saveDensity.disabled = true;
      try {
        var value = Density.normalize(densityDraft);
        await window.FirestoreDB.saveTvContentDensity(window._editingTournament.id, value);
        densitySaved = JSON.stringify(value); densityError = '';
        if (window.showNotification) window.showNotification('Tamanho da TV salvo', 'A TV aberta será atualizada.', 'success');
      } catch (error) {
        densityError = error && error.message || 'Falha ao salvar a densidade da TV.';
      }
      render();
    };
    host.querySelector('[data-tv-background]').oninput = function (event) {
      layout.background = event.target.value; touched = true;
      if (layout.backgroundMode !== 'custom') return;
      host.querySelector('[data-tv-canvas]').style.background = layout.background;
      var board = frame && frame.contentDocument && frame.contentDocument.querySelector('.tv-custom-board');
      if (board) board.style.background = layout.background;
    };
    var addLogo = host.querySelector('[data-tv-add-logo]');
    if (addLogo) addLogo.onclick = function () { layout.sections.logo.visible = true; touched = true; render(); };
    host.querySelector('[data-tv-finals-preset]').onclick = function () {
      var t = window._editingTournament, matches = [];
      try { matches = typeof window._collectAllMatches === 'function' ? window._collectAllMatches(t) || [] : t && t.matches || []; }
      catch (e) { matches = t && t.matches || []; }
      selected.layout = Core.finalsPreset(layout, matches); draft = selected.layout; touched = true; render();
    };
    host.querySelector('[data-tv-qr-bottom]').onclick = function () {
      layout.sections.qr.y = Math.round((100 - layout.sections.qr.h) * 10) / 10;
      touched = true; updateBox('qr');
    };
    host.querySelectorAll('[data-tv-source]').forEach(function (input) { input.onchange = function () {
      layout.sections[input.dataset.tvSource].source = input.value; touched = true; render();
    }; });
    host.querySelectorAll('[data-tv-add-bracket-button]').forEach(function (button) { button.onclick = function () {
      var category = button.dataset.tvAddBracketButton;
      if (!category || layout.bracketBoxes.some(function (box) { return box.category === category; })) return;
      var index = layout.bracketBoxes.length;
      layout.bracketBoxes.push({ category:category, visible:true, x:50, y:10 + (index % 3) * 16,
        w:49, h:Math.min(55, 90 - (10 + (index % 3) * 16)) });
      touched = true; render();
    }; });
    host.querySelector('[data-tv-screen-list]').onchange = function (event) {
      activePhase = Number(event.target.value); render();
    };
    host.querySelector('[data-tv-phase]').disabled = selected === screens[0];
    host.querySelector('[data-tv-phase]').onchange = function (event) {
      if (selected === screens[0]) return;
      selected.phaseIndex = Number(event.target.value); activePhase = selected.phaseIndex; touched = true; render();
    };
    host.querySelector('[data-tv-add-screen]').onclick = function () {
      var next = Array.from({ length: 12 }, function (_, i) { return i; }).find(function (i) { return !occupied.has(i); });
      if (next == null) return;
      var copy = Core.normalize(layout);
      screens.push({ phaseIndex: next, layout: copy }); activePhase = next; touched = true; render();
    };
    var removeScreen = host.querySelector('[data-tv-delete-screen]');
    if (removeScreen) removeScreen.onclick = function () {
      if (selected === screens[0]) return;
      var removedIndex = screens.indexOf(selected);
      screens = screens.filter(function (screen) { return screen !== selected; });
      if (activeLiveScreen === removedIndex) activeLiveScreen = 0;
      else if (activeLiveScreen != null && activeLiveScreen > removedIndex) activeLiveScreen--;
      activePhase = screens[0].phaseIndex; touched = true; render();
    };
    host.querySelector('[data-tv-show-screen]').onclick = async function (event) {
      var button = event.currentTarget, index = screens.indexOf(selected);
      var previous = activeLiveScreen;
      button.disabled = true; button.textContent = 'Aplicando…';
      activeLiveScreen = index;
      try {
        await window._tvEditorSaveChanges();
        if (window.showNotification) window.showNotification('Tela No ar alterada', 'A tela selecionada está disponível na TV.', 'success');
        render();
      } catch (error) {
        activeLiveScreen = previous;
        if (window.showNotification) window.showNotification('Falha ao trocar a tela No ar', error && error.message || '', 'error');
        button.disabled = false; button.textContent = 'Mostrar esta tela agora';
      }
    };
    host.querySelectorAll('[data-tv-card]').forEach(function (input) { input.onchange = function () {
      layout.card[input.dataset.tvCard] = input.checked; touched = true; render();
    }; });
    host.querySelectorAll('[data-tv-remove]').forEach(function (button) { button.onclick = function (event) {
      event.stopPropagation(); getBox(layout, button.dataset.tvRemove).visible = false; touched = true; render();
    }; });
    host.querySelectorAll('[data-tv-restore]').forEach(function (button) { button.onclick = function () {
      getBox(layout, button.dataset.tvRestore).visible = true; touched = true; render();
    }; });
    function updateBox(id) {
      var b = getBox(layout, id), el = host.querySelector('[data-tv-box="' + id + '"]');
      if (!el) return;
      el.style.left = b.x + '%'; el.style.top = b.y + '%'; el.style.width = b.w + '%'; el.style.height = b.h + '%';
      var inside = frame && frame.contentDocument && frame.contentDocument.querySelector('.tv-custom-' + id);
      if (inside) {
        inside.style.left = b.x + '%'; inside.style.top = b.y + '%';
        inside.style.width = b.w + '%'; inside.style.height = b.h + '%';
        fitPreview(frame.contentDocument, inside);
      }
      if (id === 'logo') {
        host.querySelectorAll('[data-tv-logo-size]').forEach(function (input) { input.value = b[input.dataset.tvLogoSize]; });
        host.querySelectorAll('[data-tv-logo-position]').forEach(function (input) { input.value = b[input.dataset.tvLogoPosition]; });
      }
    }
    host.querySelectorAll('[data-tv-logo-size]').forEach(function (input) { input.oninput = function () {
      var b = layout.sections.logo, key = input.dataset.tvLogoSize, value = Math.round(Number(input.value) * 10) / 10;
      if (!Number.isFinite(value)) return;
      b[key] = Math.max(5, Math.min(100 - b[key === 'w' ? 'x' : 'y'], value));
      touched = true; updateBox('logo');
    }; });
    host.querySelectorAll('[data-tv-logo-position]').forEach(function (input) { input.oninput = function () {
      var b = layout.sections.logo, key = input.dataset.tvLogoPosition, value = Number(input.value);
      if (!Number.isFinite(value)) return;
      b[key] = Math.round(Math.max(0, Math.min(100 - b[key === 'x' ? 'w' : 'h'], value)) * 10) / 10;
      touched = true; updateBox('logo');
    }; });
    host.querySelectorAll('[data-tv-box]').forEach(function (box) { box.onpointerdown = function (event) {
      if (event.target.closest('[data-tv-remove]') || (event.button !== 0 && event.pointerType === 'mouse')) return;
      event.preventDefault();
      var id = box.dataset.tvBox, b = getBox(layout, id), handle = event.target.closest('[data-tv-resize]');
      var edge = handle ? handle.dataset.tvResize : '';
      var rect = host.querySelector('[data-tv-canvas]').getBoundingClientRect();
      var guideXs = [host.querySelector('[data-tv-guide-x]'), host.querySelector('[data-tv-guide-x-end]')];
      var guideYs = [host.querySelector('[data-tv-guide-y]'), host.querySelector('[data-tv-guide-y-end]')];
      var canvas = host.querySelector('[data-tv-canvas]');
      function hideGuides() {
        guideXs.concat(guideYs).forEach(function (guide) { guide.style.display = 'none'; });
        canvas.querySelectorAll('[data-tv-guide-intermediate]').forEach(function (guide) { guide.remove(); });
      }
      var x0 = event.clientX, y0 = event.clientY, initial = { x: b.x, y: b.y, w: b.w, h: b.h };
      box.setPointerCapture(event.pointerId);
      box.onpointermove = function (move) {
        var dx = (move.clientX - x0) / rect.width * 100, dy = (move.clientY - y0) / rect.height * 100;
        var round = function (n) { return Math.round(n * 10) / 10; };
        if (edge) {
          var left = initial.x, top = initial.y, right = initial.x + initial.w, bottom = initial.y + initial.h;
          if (edge.indexOf('w') >= 0) left = Math.max(0, Math.min(right - 5, initial.x + dx));
          if (edge.indexOf('e') >= 0) right = Math.min(100, Math.max(left + 5, initial.x + initial.w + dx));
          if (edge.indexOf('n') >= 0) top = Math.max(0, Math.min(bottom - 5, initial.y + dy));
          if (edge.indexOf('s') >= 0) bottom = Math.min(100, Math.max(top + 5, initial.y + initial.h + dy));
          b.x = round(left); b.y = round(top); b.w = round(right - left); b.h = round(bottom - top);
        } else {
          b.x = round(Math.max(0, Math.min(100 - b.w, initial.x + dx)));
          b.y = round(Math.max(0, Math.min(100 - b.h, initial.y + dy)));
        }
        var others = allIds(layout).filter(function (otherId) { return otherId !== id; }).map(function (otherId) { return getBox(layout, otherId); });
        if (id === 'upcoming' || id === 'results') {
          var courts = layout.sections.courts, rows = Math.max(1, Math.ceil(((snapshot && snapshot.courts || []).length || 8) / 2));
          if (courts.visible) {
            var gap = 1.33, rowHeight = (courts.h - (rows - 1) * gap) / rows;
            for (var row = 0; row < rows; row++) others.push({ visible:true,
              x:Math.min(100, courts.x + courts.w + 1), w:0,
              y:courts.y + row * (rowHeight + gap), h:rowHeight });
          }
        }
        if (!edge && id !== 'logo') Object.assign(b, Core.snapBox(b, others, false, 2));
        else {
          var xs = [0, 100], ys = [0, 100];
          others.forEach(function (other) { if (other.visible) { xs.push(other.x, other.x + other.w); ys.push(other.y, other.y + other.h); } });
          function snap(value, targets) { return targets.reduce(function (best, target) { return Math.abs(target - value) < Math.abs(best - value) && Math.abs(target - value) < 2 ? target : best; }, value); }
          if (edge.indexOf('w') >= 0) { var rightEdge = b.x + b.w; b.x = round(snap(b.x, xs)); b.w = round(rightEdge - b.x); }
          if (edge.indexOf('e') >= 0) b.w = round(snap(b.x + b.w, xs) - b.x);
          if (edge.indexOf('n') >= 0) { var bottomEdge = b.y + b.h; b.y = round(snap(b.y, ys)); b.h = round(bottomEdge - b.y); }
          if (edge.indexOf('s') >= 0) b.h = round(snap(b.y + b.h, ys) - b.y);
          b.w = Math.max(5, b.w); b.h = Math.max(5, b.h);
        }
        hideGuides();
        var xs = [0, 100], ys = [0, 100];
        others.forEach(function (other) { if (other.visible) { xs.push(other.x, other.x + other.w); ys.push(other.y, other.y + other.h); } });
        [b.x, b.x + b.w].forEach(function (value, index) {
          var aligned = xs.find(function (target) { return Math.abs(target - value) < .15; });
          if (aligned == null) return;
          guideXs[index].style.left = aligned === 100 ? 'calc(100% - 2px)' : aligned + '%';
          guideXs[index].style.display = 'block';
        });
        [b.y, b.y + b.h].forEach(function (value, index) {
          var aligned = ys.find(function (target) { return Math.abs(target - value) < .15; });
          if (aligned == null) return;
          guideYs[index].style.top = aligned === 100 ? 'calc(100% - 2px)' : aligned + '%';
          guideYs[index].style.display = 'block';
        });
        // Mostra também as divisões das quadras que ficam dentro do box em
        // movimento. A guia dos extremos, sozinha, escondia esses encaixes.
        if ((id === 'upcoming' || id === 'results') && layout.sections.courts.visible) {
          var courts = layout.sections.courts;
          var rows = Math.max(1, Math.ceil(((snapshot && snapshot.courts || []).length || 8) / 2));
          var gap = 1.33, rowHeight = (courts.h - (rows - 1) * gap) / rows;
          var boundaries = [];
          for (var row = 0; row < rows; row++) {
            boundaries.push(courts.y + row * (rowHeight + gap));
            boundaries.push(courts.y + row * (rowHeight + gap) + rowHeight);
          }
          boundaries.forEach(function (value) {
            if (value <= b.y + .15 || value >= b.y + b.h - .15) return;
            var guide = document.createElement('div');
            guide.dataset.tvGuideIntermediate = '';
            guide.style.cssText = 'position:absolute;z-index:30;left:0;right:0;height:2px;background:#fbbf24;pointer-events:none;top:' + value + '%';
            canvas.appendChild(guide);
          });
        }
        touched = true; updateBox(id);
      };
      box.onpointerup = box.onpointercancel = function () { box.onpointermove = null; hideGuides(); };
    }; });
    host.querySelector('[data-tv-default]').onclick = function () { selected.layout = Core.defaults(); draft = selected.layout; touched = true; render(); };
    host.querySelector('[data-tv-save-live]').onclick = async function (event) {
      var btn = event.currentTarget;
      btn.disabled = true; btn.textContent = 'Salvando tela…';
      try {
        var changed = await window._tvEditorSaveChanges();
        if (window.showNotification) window.showNotification(changed ? 'Tela No ar salva' : 'Tela No ar já salva',
          changed ? 'Alterações disponíveis na TV.' : 'Nenhuma alteração pendente.', 'success');
      } catch (error) {
        if (window.showNotification) window.showNotification('Falha ao salvar a tela No ar', error && error.message || '', 'error');
      } finally { btn.disabled = false; btn.textContent = 'Salvar tela No ar'; }
    };
    host.querySelector('[data-tv-save-template]').onclick = saveTemplate;
    host.querySelector('[data-tv-load-template]').onclick = function () {
      var select = host.querySelector('[data-tv-template-list]');
      if (/^builtin-(rei-rainha|super8|neon|camis)$/.test(select.value)) {
        selected.layout = {
          'builtin-rei-rainha': Core.groupVariantPreset,
          'builtin-super8': Core.eventDayPreset,
          'builtin-neon': Core.defaults,
          'builtin-camis': Core.camisPreset
        }[select.value]();
        draft = selected.layout; touched = true;
        forceLayoutSave = true;
        if (selected === screens[0]) forceMainSave = true;
        render(); return;
      }
      var template = (window._tvTemplateCache || []).find(function (item) { return item._id === select.value; });
      if (template) { selected.layout = Core.normalize(template.tvLayout); draft = selected.layout; touched = true; forceLayoutSave = true; if (selected === screens[0]) forceMainSave = true; render(); }
    };
    host.querySelector('[data-tv-delete-template]').onclick = async function () {
      var select = host.querySelector('[data-tv-template-list]');
      var uid = window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid;
      if (!select.value || !uid) return;
      await window.FirestoreDB.deleteTvTemplate(uid, select.value); await loadTemplates();
    };
    loadTemplates();
  }
  async function loadTemplates() {
    var host = document.getElementById('tv-layout-editor');
    var uid = window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid;
    if (!host) return;
    var select = host.querySelector('[data-tv-template-list]');
    var options = '<option value="">Escolha um modelo</option>' +
      '<option value="builtin-rei-rainha">Rei/Rainha · grupos</option>' +
      '<option value="builtin-super8">Super 8 · dia de jogos</option>' +
      '<option value="builtin-neon">Neon · painel clássico</option>' +
      '<option value="builtin-camis">Camis · quadras amplas</option>';
    if (select) select.innerHTML = options;
    if (!uid || !window.FirestoreDB || typeof window.FirestoreDB.getTvTemplates !== 'function') return;
    try {
      var all = await window.FirestoreDB.getTvTemplates(uid); window._tvTemplateCache = all;
      if (select && select.isConnected) {
        var selectedValue = select.value;
        select.innerHTML = options + all.map(function (t) { return '<option value="' + esc(t._id) + '">' + esc(t.name) + '</option>'; }).join('');
        if (selectedValue && Array.from(select.options).some(function (option) { return option.value === selectedValue; })) select.value = selectedValue;
      }
    } catch (e) { if (window._warn) window._warn('Modelos de TV indisponíveis', e); }
  }
  function saveTemplate() {
    var uid = window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid;
    if (!uid || !window.FirestoreDB || typeof window.showInputDialog !== 'function') return;
    if (derivedUnavailable) return;
    window.showInputDialog('Nome do modelo de TV', 'Minha tela No ar', async function (name) {
      if (!name || !name.trim()) return;
      try {
        var selected = screens.find(function (screen) { return screen.phaseIndex === activePhase; }) || screens[0];
        await window.FirestoreDB.saveTvTemplate(uid, name.trim(), Core.normalize(selected.layout));
        await loadTemplates();
        if (window.showNotification) window.showNotification('Modelo de TV salvo', '', 'success');
      } catch (e) { if (window.showNotification) window.showNotification('Não foi possível salvar o modelo de TV', e.message || '', 'error'); }
    });
  }
  window._tvEditorSetLayout = function (value, origin) {
    if (origin === 'user' && !value) return;
    try { setState(value, null, origin || 'load'); }
    catch (e) { setState(null, null); }
    pendingSet = true;
    if (mounted && mounted.isConnected) { pendingSet = false; render(); }
  };
  window._tvEditorSetScreens = function (value, origin) {
    try { if (value) setState(layoutIsSaved && screens ? screens[0].layout : null, value, origin || 'load'); }
    catch (e) { setState(null, null); }
    pendingSet = true;
    if (mounted && mounted.isConnected) { pendingSet = false; render(); }
  };
  window._tvEditorSetResultVisibility = function (value, tournament) {
    setResultPolicy(value, tournament);
    if (mounted && mounted.isConnected) render();
  };
  window._tvEditorReadResultVisibility = function () { return resultExplicit ? ResultPolicy.normalize(resultConfig) : undefined; };
  window._tvEditorReadEffectiveResultVisibility = function () { return ResultPolicy.normalize(resultConfig); };
  window._tvEditorPrepareRotation = prepareRotation;
  window._tvEditorSetRotation = function (value, id) {
    resetRotation(value, id);
    if (mounted && mounted.isConnected) paintRotation(mounted);
  };
  window._tvEditorSetActiveScreen = function (value) {
    activeLiveScreen = savedActiveLiveScreen = Number.isInteger(value) && value >= 0 && screens && value < screens.length ? value : null;
    if (mounted && mounted.isConnected) render();
  };
  window._tvEditorReadLayout = function () { return touched ? Core.normalize(screens[0].layout) : null; };
  window._tvEditorReadScreens = function () { return touched ? Core.normalizeScreens(screens) : null; };
  window._tvEditorHasChanges = function () { return !!screens && ((touched && (forceLayoutSave || JSON.stringify(screens) !== savedBaseline)) || activeLiveScreen !== savedActiveLiveScreen || rotationChanged() || resultChanged()); };
  window._tvEditorSaveChanges = async function () {
    var t = window._editingTournament;
    if (!t || !t.id || !window.AppStore) throw new Error('Torneio indisponível para salvar a tela.');
    if (!window._tvEditorHasChanges()) return false;
    var patch = { id:t.id };
    if (touched && (forceLayoutSave || JSON.stringify(screens) !== savedBaseline)) patch.tvScreens = window._tvEditorReadScreens();
    if (touched && (forceMainSave || JSON.stringify(screens[0].layout) !== savedDefaultLayout)) patch.tvLayout = window._tvEditorReadLayout();
    if (activeLiveScreen !== savedActiveLiveScreen) patch.tvActiveScreen = activeLiveScreen == null ? 0 : activeLiveScreen;
    if (resultChanged()) patch.tvResultVisibility = ResultPolicy.normalize(resultConfig);
    var editingRotation = rotation, editingScreens = screens, selectedScreen = activeLiveScreen;
    var screenBaseline = JSON.stringify(screens), layoutBaseline = JSON.stringify(screens[0].layout);
    var prepared = prepareRotation(), rotationBaseline = JSON.stringify(rotation);
    if (prepared) patch.tvRotation = await prepared(t.id);
    await window.AppStore.addTournament(patch);
    if (rotation !== editingRotation || screens !== editingScreens) return true;
    if (prepared) savedRotation = rotationBaseline;
    savedBaseline = screenBaseline;
    savedDefaultLayout = layoutBaseline;
    forceLayoutSave = false;
    forceMainSave = false;
    savedActiveLiveScreen = selectedScreen;
    if (patch.tvResultVisibility && JSON.stringify(resultConfig) === JSON.stringify(patch.tvResultVisibility)) {
      resultBaseline = JSON.stringify(resultConfig); resultSavedExplicit = true;
    }
    return true;
  };
  window._tvEditorRefreshPreview = function () { if (mounted && mounted.isConnected) render(); };
  document.addEventListener('input', function (event) {
    if (event.target && /^tourn-(cover-|title-color)/.test(event.target.id || '')) window._tvEditorRefreshPreview();
  });
  function mount() {
    var details = document.getElementById('tv-personalization');
    var phase = document.getElementById('fase1-box');
    var host = document.getElementById('tv-layout-editor');
    if (mounted && !mounted.isConnected && !host) {
      mounted = null;
      if (!pendingSet) resetRotation(null);
      if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
    }
    if (!details || !phase || !host || mounted === host) return;
    phase.parentNode.insertBefore(details, phase); mounted = host;
    if (!pendingSet) {
      resetRotation(null);
      setState(null, null);
      setResultPolicy(undefined, null);
      var editField = document.getElementById('edit-tournament-id');
      if (window._editingTournament && (!editField || String(editField.value || '') === String(window._editingTournament.id || ''))) {
        try { resetRotation(window._editingTournament.tvRotation, window._editingTournament.id);
          var tournament = window._editingTournament;
          requestVenueLogo(tournament);
          setState(tournament.tvLayout || null, tournament.tvScreens || null, 'load');
          setResultPolicy(window._editingTournament.tvResultVisibility, window._editingTournament);
          activeLiveScreen = savedActiveLiveScreen = Number.isInteger(window._editingTournament.tvActiveScreen) ? window._editingTournament.tvActiveScreen : null;
          var selectedIndex = activeLiveScreen == null ? screens.findIndex(function (screen) {
            return screen.phaseIndex === Number(tournament.currentPhaseIndex || 0);
          }) : activeLiveScreen;
          if (screens[selectedIndex]) activePhase = screens[selectedIndex].phaseIndex; }
        catch (e) { setState(null, null); }
      }
    }
    pendingSet = false; render();
  }
  var observer = new MutationObserver(mount);
  observer.observe(document.documentElement, { childList: true, subtree: true }); mount();
})();
