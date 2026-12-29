/* tabela de cor ausente (teste headless) => devolve a cor crua, como antes da 2.0.94 */
if (typeof window !== 'undefined' && !window._spCor) window._spCor = function (c) { return c; };
// tournaments-categories.js — Category system (extracted from tournaments.js)

(function() {
var _t = window._t || function(k) { return k; };

// Qual torneio o gerenciador de categorias está mostrando. A delegação de cliques (mais
// abaixo) lê daqui em vez de receber o id em cada botão — os botões são montados em DOIS
// lugares e nenhum deles carrega `data-tid`.
// ⛔ DECLARADO AQUI, e não junto da delegação: lá ele ficaria DEPOIS dos três pontos que o
// atribuem. Funcionava por içamento do `var`, e é exatamente o tipo de coisa que o próximo
// leitor lê errado.
var _catMgrTid = null;

// A mesma regra é usada pelos painéis, pelo sorteio no servidor e pelo avanço.
window._isMulticategoria = function(t) {
    return !!(t && Array.isArray(t.combinedCategories) && t.combinedCategories.length > 1);
};

// ========== Category enrollment helpers ==========
// Maps user gender to tournament gender category codes
window._userGenderToCatCodes = function(userGender) {
    if (!userGender) return [];
    var g = userGender.toLowerCase().trim();
    var codes = [];
    if (g === 'feminino' || g === 'female' || g === 'fem' || g === 'f') {
        codes.push('fem', 'misto_aleatorio', 'misto_obrigatorio');
    } else if (g === 'masculino' || g === 'male' || g === 'masc' || g === 'm') {
        codes.push('masc', 'misto_aleatorio', 'misto_obrigatorio');
    } else {
        // Non-binary or other — eligible for misto categories
        codes.push('misto_aleatorio', 'misto_obrigatorio');
    }
    return codes;
};

/* ⛔ `_isLigaFormat` SAIU DAQUI (23/set/2026) — era uma SEGUNDA casa, e era ela que ganhava:
 * o `index.html` carrega `tournaments-utils.js` antes deste arquivo, então esta atribuição
 * (sem guarda) sobrescrevia a de lá e matava o ramo ciente de FASE que existia nela.
 * A casa única é `js/views/tournaments-utils.js`, e a pergunta da FASE virou
 * `window._faseCorrenteEhLiga` no mesmo arquivo. Travado por
 * tests/uma-definicao-de-liga.test.js. */

// Get participant categories as array (backward compat: string → [string])
window._getParticipantCategories = function(p) {
    if (!p || typeof p !== 'object') return [];
    if (Array.isArray(p.categories) && p.categories.length > 0) return p.categories;
    if (p.category) return [p.category];
    return [];
};

window._uncategorizedDrawParticipants = function(t) {
    if (!window._isMulticategoria(t)) return [];
    var participants = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    return participants.filter(function(p) {
        return !window._getParticipantCategories(p).some(function(cat) { return !!String(cat || '').trim(); });
    });
};

// Check if participant belongs to a specific category
window._participantInCategory = function(p, cat) {
    return window._getParticipantCategories(p).indexOf(cat) !== -1;
};

// Set participant categories (writes both .categories array and .category for compat)
window._setParticipantCategories = function(p, cats) {
    if (!p || typeof p !== 'object') return;
    p.categories = Array.isArray(cats) ? cats : [cats];
    p.category = p.categories[0] || '';
};

// Add a category to a participant (for non-exclusive enrollment)
window._addParticipantCategory = function(p, cat) {
    var current = window._getParticipantCategories(p);
    if (current.indexOf(cat) === -1) current.push(cat);
    window._setParticipantCategories(p, current);
};

// Display name for categories: simplifies "Misto Aleat." and "Misto Obrig." to just "Misto"
// Full name only appears in rules, tournament card, and detail info.
window._displayCategoryName = function(cat) {
    if (!cat) return '';
    // "Misto Aleat. A" → "Misto A", "Misto Obrig. B" → "Misto B", "Misto Aleat." → "Misto"
    var display = String(cat).replace(/^Misto Aleat\.\s*/i, 'Misto ').replace(/^Misto Obrig\.\s*/i, 'Misto ').trim();
    return window.ScoreplacePhaseCallOrder && typeof window.ScoreplacePhaseCallOrder.categoryTitle === 'function'
        ? window.ScoreplacePhaseCallOrder.categoryTitle(display) : display;
};

// Sort categories respecting the skill order defined by the organizer.
// E.g., if skillCategories = ['A','B','C','D'], then:
//   "Fem A" < "Fem B" < "Fem C/D" < "Masc A" < "Masc A/B" < "Masc C"
// Merged categories like "A/B" sort by their earliest component.
// Gender prefix order: Fem, Masc, Misto Aleat., Misto Obrig.
window._sortCategoriesBySkillOrder = function(categories, skillCats) {
    if (!categories || categories.length <= 1) return categories;
    if (!skillCats || skillCats.length === 0) return categories;

    var genderOrder = ['Fem', 'Masc', 'Misto Aleat.', 'Misto Obrig.'];
    var skillOrder = {};
    skillCats.forEach(function(sc, i) { skillOrder[sc.trim()] = i; });

    function getCatSortKey(cat) {
        // Determine gender prefix index
        var genderIdx = genderOrder.length; // default: after all known prefixes
        var suffix = cat;
        for (var g = 0; g < genderOrder.length; g++) {
            if (cat.toLowerCase().startsWith(genderOrder[g].toLowerCase())) {
                genderIdx = g;
                suffix = cat.substring(genderOrder[g].length).trim();
                break;
            }
        }
        // Determine skill index from the suffix (possibly merged like "A/B")
        // Use the earliest (lowest-index) component
        var skillIdx = 9999;
        if (suffix === '') {
            // Bare prefix (all skills merged) — sort at position 0 within this gender
            skillIdx = -1;
        } else {
            var parts = suffix.split('/');
            parts.forEach(function(s) {
                var trimmed = s.trim();
                if (skillOrder.hasOwnProperty(trimmed) && skillOrder[trimmed] < skillIdx) {
                    skillIdx = skillOrder[trimmed];
                }
            });
        }
        return { gender: genderIdx, skill: skillIdx };
    }

    var sorted = categories.slice().sort(function(a, b) {
        var keyA = getCatSortKey(a);
        var keyB = getCatSortKey(b);
        if (keyA.gender !== keyB.gender) return keyA.gender - keyB.gender;
        return keyA.skill - keyB.skill;
    });
    return sorted;
};

// Non-exclusive gender prefixes (participant can be in these + one exclusive)
window._nonExclusivePrefixes = ['misto aleat.', 'misto obrig.', 'misto'];

// Get the gender prefix of a category (e.g., "Fem A" → "Fem", "Misto Aleat. B" → "Misto Aleat.")
window._getCategoryGenderPrefix = function(cat) {
    if (!cat) return '';
    var prefixes = ['Misto Aleat.', 'Misto Obrig.', 'Fem', 'Masc', 'Misto'];
    for (var i = 0; i < prefixes.length; i++) {
        if (cat.indexOf(prefixes[i]) === 0) return prefixes[i];
    }
    return cat;
};

// Given eligible categories, group into exclusive (pick one) and non-exclusive (can add all)
// Exclusive = Fem/Masc categories (pick one). Non-exclusive = Misto (can combine with exclusive)
window._groupEligibleCategories = function(eligibleCats) {
    var exclusive = [];
    var nonExclusive = [];
    var nonExclPrefixes = window._nonExclusivePrefixes;
    eligibleCats.forEach(function(cat) {
        var prefix = window._getCategoryGenderPrefix(cat);
        var isNonExcl = nonExclPrefixes.some(function(np) {
            return prefix.toLowerCase() === np.toLowerCase();
        });
        if (isNonExcl) {
            nonExclusive.push(cat);
        } else {
            exclusive.push(cat);
        }
    });
    return { exclusive: exclusive, nonExclusive: nonExclusive };
};

// ── Categoria ↔ Perfil (v2.3.92) ──────────────────────────────────────────────
// Parse os tokens de uma categoria combinada: gênero / habilidade / idade.
//   "Masc 40+ B" → { gender:'masc', skill:'B', age:40 }
//   "Fem A/B"    → { gender:'fem', skill:'A', age:null }  (skill = primeiro token)
//   "50+"        → { gender:null, skill:null, age:50 }
window._categoryAxisTokens = function(cat, skillRef) {
    var out = { gender: null, skill: null, age: null };
    if (!cat) return out;
    var low = String(cat).toLowerCase();
    if (low.indexOf('misto') === 0) out.gender = 'misto';
    else if (low.indexOf('fem') === 0) out.gender = 'fem';
    else if (low.indexOf('masc') === 0) out.gender = 'masc';
    var ageM = String(cat).match(/(\d+)\+/);
    if (ageM) out.age = parseInt(ageM[1]);
    var skillSet = {};
    var ref = (Array.isArray(skillRef) && skillRef.length > 0) ? skillRef : ['A', 'B', 'C', 'D', 'FUN'];
    ref.forEach(function(s) { skillSet[String(s).toUpperCase()] = 1; });
    String(cat).split(/[\s/]+/).forEach(function(tok) {
        var up = tok.trim().toUpperCase();
        if (!out.skill && skillSet[up]) out.skill = up;
    });
    return out;
};

// Quais dados do perfil FALTAM pra encaixar o participante nas categorias do
// torneio. Retorna { missing:['gênero','habilidade','idade'], usesGender, usesSkill, usesAge }.
// "Falta" = a categoria usa aquele eixo E o participante não tem o dado.
window._categoryMissingFields = function(p, t) {
    var res = { missing: [], usesGender: false, usesSkill: false, usesAge: false };
    if (!p || !t) return res;
    var allCats = (typeof window._getTournamentCategories === 'function')
        ? window._getTournamentCategories(t) : (t.combinedCategories || []);
    if (!Array.isArray(allCats) || allCats.length === 0) return res;
    var skillRef = (Array.isArray(t.skillCategories) && t.skillCategories.length > 0) ? t.skillCategories : ['A', 'B', 'C', 'D', 'FUN'];
    allCats.forEach(function(cat) {
        var tk = window._categoryAxisTokens(cat, skillRef);
        if (tk.gender === 'fem' || tk.gender === 'masc') res.usesGender = true;
        if (tk.skill) res.usesSkill = true;
        if (tk.age) res.usesAge = true;
    });
    // Habilidade do participante (por modalidade, com fallback legado defaultCategory)
    var tSport = t.sport ? String(t.sport).trim() : null;
    var hasSkill = false;
    // v1.3.39: gênero/skill/idade resolvidos PELO PERFIL (uid), fallback pro gravado.
    var _smA = window._pSkillMap(p);
    if (_smA && tSport && _smA[tSport]) hasSkill = true;
    if (!hasSkill && window._pDefaultCat(p)) hasSkill = true;

    if (res.usesGender && !window._pGender(p)) res.missing.push('gênero');
    if (res.usesSkill && !hasSkill) res.missing.push('habilidade');
    if (res.usesAge && !window._pBirth(p)) res.missing.push('data de nascimento');
    return res;
};

// Escreve no perfil do usuário ATUAL os dados implicados pela categoria escolhida
// na inscrição (categoria → perfil). gênero e habilidade-por-modalidade. A data de
// nascimento (categorias de idade) é tratada à parte no fluxo de inscrição.
// Idempotente: só grava o que ainda não está no perfil (não sobrescreve à toa).
window._applyCategoryToProfile = async function(cat, t) {
    var user = window.AppStore && window.AppStore.currentUser;
    if (!user || !cat || !t) return;
    var skillRef = (Array.isArray(t.skillCategories) && t.skillCategories.length > 0) ? t.skillCategories : ['A', 'B', 'C', 'D', 'FUN'];
    var tk = window._categoryAxisTokens(cat, skillRef);
    var patch = {};
    if ((tk.gender === 'fem' || tk.gender === 'masc') && !user.gender) {
        user.gender = tk.gender === 'fem' ? 'feminino' : 'masculino';
        patch.gender = user.gender;
    }
    var tSport = t.sport ? String(t.sport).trim() : null;
    if (tk.skill && tSport) {
        if (!user.skillBySport || typeof user.skillBySport !== 'object') user.skillBySport = {};
        if (!user.skillBySport[tSport]) {
            user.skillBySport[tSport] = tk.skill;
            patch.skillBySport = user.skillBySport;
        }
    }
    if (Object.keys(patch).length === 0) return;
    try {
        if (user.uid && window.FirestoreDB && window.FirestoreDB.completeOwnEligibilityProfile) {
            await window.FirestoreDB.completeOwnEligibilityProfile(patch);
        }
    } catch (e) { window._warn('[_applyCategoryToProfile] save falhou', e); }
};

// Pede a data de nascimento na inscrição (torneio com categoria de idade) e
// grava no perfil. cb(birthDate 'YYYY-MM-DD') ou cb(null) se cancelar.
window._askBirthDateForEnroll = function(t, cb) {
    var modalId = 'modal-birthdate-enroll';
    var old = document.getElementById(modalId);
    if (old) old.remove();
    var maxDate = new Date().toISOString().slice(0, 10);
    var html = '<div class="modal" id="' + modalId + '" style="display:flex;position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:10040;justify-content:center;align-items:center;padding:16px;">' +
        '<div class="modal-content" style="background:var(--bg-card,#1a2235);color:var(--text-main,#fff);border-radius:15px;padding:24px;max-width:380px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,0.4);box-sizing:border-box;">' +
        '<h2 style="margin:0 0 8px;font-size:1.1rem;">🎂 Data de nascimento</h2>' +
        '<p style="margin:0 0 16px;opacity:0.8;font-size:0.9rem;line-height:1.45;">Este torneio tem categorias por idade. Informe sua data de nascimento para concluir a inscrição — ela também fica salva no seu perfil.</p>' +
        '<input type="date" id="birthdate-enroll-input" max="' + maxDate + '" style="width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid var(--sp-b-255-255-255-018,rgba(255,255,255,0.18));background:var(--bg-darker,#0f1626);color:var(--text-main,#fff);font-size:1rem;margin-bottom:18px;">' +
        '<div style="display:flex;gap:10px;">' +
        '<button class="btn btn-outline" id="birthdate-enroll-cancel" style="flex:1;cursor:pointer;">Cancelar</button>' +
        '<button class="btn btn-primary" id="birthdate-enroll-ok" style="flex:1;cursor:pointer;">Confirmar</button>' +
        '</div></div></div>';
    document.body.insertAdjacentHTML('beforeend', html);
    var modal = document.getElementById(modalId);
    function close() { if (modal) modal.remove(); }
    document.getElementById('birthdate-enroll-cancel').addEventListener('click', function() { close(); if (cb) cb(null); });
    document.getElementById('birthdate-enroll-ok').addEventListener('click', function() {
        var val = (document.getElementById('birthdate-enroll-input') || {}).value || '';
        if (!val) { if (typeof window.showNotification === 'function') window.showNotification('Informe a data', 'Selecione sua data de nascimento.', 'warning'); return; }
        var user = window.AppStore && window.AppStore.currentUser;
        if (user) {
            user.birthDate = val;
            try {
                if (user.uid && window.FirestoreDB && window.FirestoreDB.completeOwnEligibilityProfile) {
                    window.FirestoreDB.completeOwnEligibilityProfile({ birthDate: val });
                }
            } catch (_e) {}
        }
        close();
        if (cb) cb(val);
    });
};

// Resolve enrollment category for a participant.
// Shows a modal if multiple eligible categories. Auto-picks if only one.
window._resolveEnrollmentCategory = function(tId, callback) {
    var t = window._findTournamentById(tId);
    if (!t) { if (callback) callback(null); return; }
    // Use _getTournamentCategories so genderCategories/skillCategories work as
    // fallback when combinedCategories is missing (e.g. older tournament saves).
    var allCats = window._getTournamentCategories(t);
    if (!Array.isArray(allCats)) allCats = [];
    if (allCats.length === 0) {
        if (callback) callback(null); // No categories
        return;
    }

    var user = window.AppStore.currentUser;

    // ── v2.4.22: NUNCA bloquear a inscrição pedindo escolha ───────────────────
    // Decisão do dono: "tira essa porra de exigir que a pessoa escolha qualquer
    // coisa e inscreve de qualquer jeito quem clicar". A resolução de categoria
    // é 100% em silêncio: tenta deduzir do perfil (gênero/idade/habilidade); se
    // ficar ambígua, inscreve SEM categoria (callback(null) → fail-open) e o
    // organizador ajusta depois. Sem prompt de data de nascimento, sem picker.
    // Categoria de idade só é aplicada se o birthDate JÁ existir no perfil.

    // ── v2.3.92: a categoria resolvida (auto ou escolhida) grava no perfil ────
    // (gênero/habilidade). Mutação de currentUser é síncrona antes do callback,
    // então o snapshot do participante na inscrição já sai preenchido.
    var _origCallback = callback;
    callback = function(selectedCat) {
        if (selectedCat && typeof window._applyCategoryToProfile === 'function') {
            try { window._applyCategoryToProfile(selectedCat, t); } catch (_e) {}
        }
        if (_origCallback) _origCallback(selectedCat);
    };

    if (allCats.length === 1) {
        if (callback) callback(allCats[0]);
        return;
    }

    var eligible = allCats.slice();

    // ── 1. Filtrar por gênero ──────────────────────────────────────────────
    if (user && user.gender) {
        var validGenderCodes = window._userGenderToCatCodes(user.gender);
        // prefixos de gênero reconhecidos nas categorias combinadas
        var genderPrefixMap = { fem: 'fem', masc: 'masc', misto_aleatorio: 'misto aleat.', misto_obrigatorio: 'misto obrig.' };
        var allGenderPrefixes = ['fem', 'masc', 'misto aleat.', 'misto obrig.'];
        var filtered = eligible.filter(function(cat) {
            var prefix = cat.split(' ')[0].toLowerCase();
            var firstTwo = (cat.split(' ').slice(0, 2).join(' ')).toLowerCase();
            // Categoria sem prefixo de gênero (ex: "A", "B", "40+") — sem filtro
            var hasGenderPrefix = allGenderPrefixes.some(function(gp) {
                return cat.toLowerCase().startsWith(gp);
            });
            if (!hasGenderPrefix) return true;
            return validGenderCodes.some(function(code) {
                var label = genderPrefixMap[code] || code;
                return cat.toLowerCase().startsWith(label);
            });
        });
        if (filtered.length > 0) eligible = filtered;
    }
    if (eligible.length === 1) { if (callback) callback(eligible[0]); return; }

    // ── 2. Filtrar por faixa etária (birthDate do perfil) ─────────────────
    var birthDate = user && user.birthDate;
    if (birthDate) {
        var bd = new Date(birthDate);
        if (!isNaN(bd.getTime())) {
            var now = new Date();
            var age = now.getFullYear() - bd.getFullYear();
            if (now.getMonth() < bd.getMonth() || (now.getMonth() === bd.getMonth() && now.getDate() < bd.getDate())) age--;
            // Quais faixas etárias existem nas categorias elegíveis?
            var ageBuckets = [];
            eligible.forEach(function(cat) {
                var m = cat.match(/(\d+)\+/);
                if (m) { var v = parseInt(m[1]); if (ageBuckets.indexOf(v) === -1) ageBuckets.push(v); }
            });
            if (ageBuckets.length > 0) {
                // Seleciona o maior threshold que o usuário atingiu (bucket exclusivo)
                ageBuckets.sort(function(a, b) { return b - a; });
                var myBucket = null;
                for (var bi = 0; bi < ageBuckets.length; bi++) {
                    if (age >= ageBuckets[bi]) { myBucket = ageBuckets[bi]; break; }
                }
                if (myBucket !== null) {
                    var byAge = eligible.filter(function(cat) { return cat.indexOf(myBucket + '+') !== -1; });
                    if (byAge.length > 0) eligible = byAge;
                } else {
                    // Usuário mais jovem que todos os buckets — remove categorias de idade
                    var noAge = eligible.filter(function(cat) { return !cat.match(/\d+\+/); });
                    if (noAge.length > 0) eligible = noAge;
                }
            }
        }
    }
    if (eligible.length === 1) { if (callback) callback(eligible[0]); return; }

    // ── 3. Filtrar por habilidade (skillBySport ou defaultCategory) ────────
    var profileSkill = null;
    if (user && user.skillBySport && typeof user.skillBySport === 'object') {
        var tSport = t.sport ? String(t.sport).trim() : null;
        if (tSport && user.skillBySport[tSport]) profileSkill = String(user.skillBySport[tSport]).trim().toUpperCase();
    }
    if (!profileSkill && user && user.defaultCategory) {
        profileSkill = String(user.defaultCategory).trim().toUpperCase();
    }
    if (profileSkill) {
        // v2.1.80: o filtro de habilidade só pode estreitar entre categorias que
        // TÊM token de habilidade (A/B/C/D/FUN). Categorias sem token de skill —
        // personalizadas ("Fem Pro") e de idade ("Fem 40+") — precisam SOBREVIVER
        // pro picker, senão a pessoa nunca conseguiria escolhê-las quando tem
        // habilidade no perfil. Antes o filtro descartava tudo que não casasse o
        // skill, sumindo com as personalizadas.
        var skillSet = {};
        var skillRef = (Array.isArray(t.skillCategories) && t.skillCategories.length > 0) ? t.skillCategories : ['A', 'B', 'C', 'D', 'FUN'];
        skillRef.forEach(function(s) { skillSet[String(s).toUpperCase()] = 1; });
        var hasSkillTok = function(cat) {
            return cat.split(' ').some(function(tok) { return skillSet[tok.toUpperCase()]; });
        };
        var skillBearing = eligible.filter(hasSkillTok);
        var nonSkill = eligible.filter(function(c) { return !hasSkillTok(c); });
        if (skillBearing.length > 0) {
            var matched = skillBearing.filter(function(cat) {
                return cat.split(' ').some(function(tok) { return tok.toUpperCase() === profileSkill; });
            });
            var keptSkill = matched.length > 0 ? matched : skillBearing;
            eligible = keptSkill.concat(nonSkill);
        }
    }
    if (eligible.length === 1) { if (callback) callback(eligible[0]); return; }

    // ── 4. Ainda ambíguo — NÃO mostrar picker (v2.4.22) ────────────────────
    // O dono decidiu que ninguém deve ser barrado pra escolher categoria. Quando
    // o perfil não permite deduzir uma única categoria, inscreve SEM categoria
    // (callback(null) → fail-open) e o organizador atribui depois na tela de
    // inscritos. Zero modal, zero "processando".
    if (callback) callback(null);
};

// Apply gender categories and update UI
window._applyGenderCatUI = function(tId, selected) {
    var t = window._findTournamentById(tId);
    if (!t) return;
    var checkboxes = {
        'fem': document.getElementById('cat-gender-fem'),
        'masc': document.getElementById('cat-gender-masc'),
        'misto_aleatorio': document.getElementById('cat-gender-misto-aleatorio'),
        'misto_obrigatorio': document.getElementById('cat-gender-misto-obrigatorio')
    };
    for (var key in checkboxes) {
        if (checkboxes[key]) checkboxes[key].checked = (selected[key] ? true : false);
    }
};

// Toggle a gender category button
window._toggleGenderCat = function(code) {
    var btn = document.getElementById('cat-btn-' + code);
    if (!btn) return;
    btn.classList.toggle('active');
    var state = {
        'fem': document.getElementById('cat-btn-fem') && document.getElementById('cat-btn-fem').classList.contains('active'),
        'masc': document.getElementById('cat-btn-masc') && document.getElementById('cat-btn-masc').classList.contains('active'),
        'misto_aleatorio': document.getElementById('cat-btn-misto-aleatorio') && document.getElementById('cat-btn-misto-aleatorio').classList.contains('active'),
        'misto_obrigatorio': document.getElementById('cat-btn-misto-obrigatorio') && document.getElementById('cat-btn-misto-obrigatorio').classList.contains('active')
    };
    window._updateCategoryPreview(state);
};

// Update preview pills as user toggles gender categories
window._updateCategoryPreview = function(genderState) {
    var skillCats = [];
    var skillInputs = document.querySelectorAll('input[name="skill-cat"]');
    skillInputs.forEach(function(inp) {
        if (inp.value && inp.value.trim()) skillCats.push(inp.value.trim());
    });
    var container = document.getElementById('category-preview');
    if (!container) return;
    container.innerHTML = '';
    var combined = [];
    for (var g in genderState) {
        if (!genderState[g]) continue;
        var genderPrefix = g === 'fem' ? 'Fem' : (g === 'masc' ? 'Masc' : (g === 'misto_aleatorio' ? 'Misto Aleat.' : 'Misto Obrig.'));
        if (skillCats.length === 0) {
            combined.push(genderPrefix);
        } else {
            for (var i = 0; i < skillCats.length; i++) {
                combined.push(genderPrefix + ' ' + skillCats[i]);
            }
        }
    }
    combined.forEach(function(cat) {
        var pill = document.createElement('span');
        pill.className = 'category-pill';
        pill.style.cssText = 'display:inline-block;background:#dbeafe;color:#1e40af;padding:6px 12px;border-radius:20px;font-size:0.85rem;margin-right:8px;margin-bottom:8px;border:1px solid #93c5fd;';
        pill.textContent = cat;
        container.appendChild(pill);
    });
};

// Get combined tournament categories (cross-product of genders and skills)
window._getTournamentCategories = function(t) {
    if (!t) return [];
    // Inscrições canônicas carregam IDs opacos; a tela sempre exibe o rótulo
    // configurado, nunca o ID (inclusive para torneios legados traduzidos).
    if (t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint) {
        // Ausente ou vazio não autoriza reconstruir categorias removidas por
        // `combinedCategories` ou pelos eixos antigos.
        return (Array.isArray(t.categoryDefinitions) ? t.categoryDefinitions : [])
            .filter(function(def) { return def && def.enabled !== false && def.label; })
            .map(function(def) { return String(def.label).trim(); })
            .filter(Boolean);
    }
    if (Array.isArray(t.combinedCategories) && t.combinedCategories.length > 0) return t.combinedCategories;
    // Backward compat: compute from gender/skill arrays if they exist
    // v2.1.80: custom categories são "skill-like" — entram junto da habilidade.
    var combined = [];
    var genders = t.genderCategories || [];
    var skills = (t.skillCategories || []).concat(t.customCategories || []);
    if (genders.length === 0 && skills.length === 0) return combined;
    if (genders.length === 0) {
        for (var s = 0; s < skills.length; s++) {
            combined.push(skills[s]);
        }
    } else if (skills.length === 0) {
        for (var g = 0; g < genders.length; g++) {
            combined.push(genders[g]);
        }
    } else {
        for (var g = 0; g < genders.length; g++) {
            for (var s = 0; s < skills.length; s++) {
                combined.push(genders[g] + ' ' + skills[s]);
            }
        }
    }
    return combined;
};

// A categoria única continua no modelo para inscrição, sorteio e resultados;
// no card ela não diferencia ninguém e não precisa de etiqueta.
window._showTournamentCategoryLabels = function(t) {
    var cats = window._getTournamentCategories(t);
    var labels = new Set((cats || []).map(function(cat) { return String(cat || '').trim(); }).filter(Boolean));
    if (labels.size > 0 || !t) return labels.size > 1;
    // Dados legados podem trazer categorias nos jogos sem a lista configurada.
    // Use-as só quando distinguem de fato dois caminhos competitivos.
    var addMatches = function(matches) {
        if (!Array.isArray(matches) || labels.size > 1) return;
        matches.forEach(function(match) {
            var label = String(match && (match.category || match.categoryName) || '').trim();
            if (label) labels.add(label);
        });
    };
    addMatches(t.matches);
    (Array.isArray(t.rounds) ? t.rounds : []).forEach(function(round) { addMatches(round && round.matches); });
    (Array.isArray(t.phases) ? t.phases : []).forEach(function(phase) {
        addMatches(phase && phase.matches);
        (phase && Array.isArray(phase.rounds) ? phase.rounds : []).forEach(function(round) { addMatches(round && round.matches); });
    });
    return labels.size > 1;
};

// Traduz a categoria estrutural recebida do servidor para a apresentação da
// tela. O ID continua sendo usado nas mutações; somente o rótulo sai para o
// usuário. Sem esta ponte, `legacy-<hash>` aparecia como se fosse categoria e
// a dupla era marcada como pendente depois de uma atualização do elenco.
window._displayTournamentCategory = function(t, raw) {
    var value = String(raw || '').trim();
    if (!value || !t) return '';
    var defs = Array.isArray(t.categoryDefinitions) ? t.categoryDefinitions : [];
    for (var i = 0; i < defs.length; i++) {
        var def = defs[i];
        if (!def) continue;
        if (String(def.id || '').trim() === value) return String(def.label || value).trim();
        if (String(def.label || '').trim().toLocaleLowerCase() === value.toLocaleLowerCase()) return String(def.label).trim();
    }
    return value;
};

// NOTE: _confirmMergeCategories, _executeMerge, _executeUnmerge are defined
// as local functions inside the IIFE below (lines ~1043, ~1110, ~1352).
// They are only called internally by the category manager drag-and-drop system.

// ── A tag "Misto" no card só existe quando ela DIZ A VERDADE (v1.6.81) ───────
// Relato do dono (02/ago/2026): o card do "Confra BT Alta da Clínica 2026" mostrava
// "Misto 7" sem o torneio ser misto OBRIGATÓRIO. MEDIDO na produção antes do fix
// (tour_1780009816637): as pessoas com categoria 'Misto' ali são TODAS mulheres
// (7 com gênero declarado no perfil + 1 sem) — zero homens. "Misto" não descrevia nada.
//
// REGRA (dono): misto OBRIGATÓRIO → a tag é da CONFIGURAÇÃO do torneio (times 50/50),
// então aparece sempre. Misto NÃO obrigatório → a tag é uma AFIRMAÇÃO sobre os inscritos,
// e só vale com proporção 1:1 EXATA de gênero entre eles. Sem 1:1 → nenhuma tag de gênero
// misto no card (as demais categorias seguem intactas).
//
// "Obrigatório" pode vir de dois lugares, porque duas telas gravam formatos diferentes:
// o construtor de torneio grava a chave crua em t.genderCategories ('misto_obrigatorio')
// e o rótulo em combinedCategories ('Misto Obrig. C'); o toggle da Análise de Inscritos
// grava só 'Misto'. Os dois são checados.
window._isMistoObrigatorio = function(cat, t) {
    if (/obrig/i.test(String(cat || ''))) return true;   // 'Misto Obrig. C' / 'misto_obrigatorio'
    // Nome puro ('Misto') → a natureza vem da configuração do torneio.
    var gc = (t && Array.isArray(t.genderCategories)) ? t.genderCategories : [];
    for (var i = 0; i < gc.length; i++) { if (/obrig/i.test(String(gc[i] || ''))) return true; }
    return false;
};

// Gênero de CADA PESSOA de uma inscrição (dupla conta os dois membros, um a um).
// Identidade é uid → o gênero vem do PERFIL VIVO (project_uid_identity_canon_locked);
// o campo gravado na inscrição só entra como fallback de doc legado / guest sem conta.
// Retorna 'Fem' | 'Masc' | 'none' por pessoa.
window._entryGenderList = function(p) {
    if (!p || typeof p !== 'object') return [];
    var canon = (typeof window._canonGender === 'function') ? window._canonGender : function(g) {
        var s = String(g || '').trim().toLowerCase();
        if (s.indexOf('fem') === 0 || s === 'f') return 'Fem';
        if (s.indexOf('masc') === 0 || s === 'm') return 'Masc';
        return 'none';
    };
    var uids = [];
    var push = function(u) { if (u && typeof u === 'string' && uids.indexOf(u) === -1) uids.push(u); };
    push(p.p1Uid); push(p.p2Uid);
    if (Array.isArray(p.participants)) p.participants.forEach(function(s) { if (s) push(s.uid); });
    if (uids.length === 0) push(p.uid);
    // Guest (sem conta, sem uid): só o gênero gravado na inscrição.
    if (uids.length === 0) return [canon(p.gender)];
    /* ⛔ PELO RESOLVEDOR CENTRAL, não pelo perfil cru (23/set/2026): é esta contagem que decide
     * categoria mista e elegibilidade, e ignorar a decisão do organizador punha a tela contra o
     * sorteio. Sem marca, o resolvedor devolve o perfil — comportamento de sempre. */
    return uids.map(function(u) {
        var g = '';
        if (u === p.p1Uid && window._pGenderMembro) g = window._pGenderMembro(p, 'p1');
        else if (u === p.p2Uid && window._pGenderMembro) g = window._pGenderMembro(p, 'p2');
        else if (u === p.uid && window._pGender) g = window._pGender(p);
        if (!g && typeof window._genderForUid === 'function') g = window._genderForUid(u) || '';
        if (!g && u === p.uid) g = p.gender || '';   // fallback do doc legado
        return canon(g);
    });
};

// Conta Fem/Masc/desconhecido entre as PESSOAS de uma categoria.
window._categoryGenderTally = function(cat, parts) {
    var tally = { fem: 0, masc: 0, unknown: 0 };
    (parts || []).forEach(function(p) {
        if (!p || typeof p !== 'object') return;
        if (!window._participantInCategory(p, cat)) return;
        window._entryGenderList(p).forEach(function(g) {
            if (g === 'Fem') tally.fem++;
            else if (g === 'Masc') tally.masc++;
            else tally.unknown++;
        });
    });
    return tally;
};

// A pílula desta categoria deve aparecer no card? Só a de gênero MISTO tem condição —
// todas as outras (Fem, Masc, habilidade, idade) passam sempre.
// Gênero desconhecido BLOQUEIA: "1:1 exata" é uma afirmação que precisa de prova, e
// pessoa sem gênero declarado (ou perfil ainda não carregado) não prova nada. Errar
// escondendo é o pedido do dono — tag que mente é pior que tag que não existe.
window._categoryTagVisible = function(t, cat, parts) {
    var skillRef = (t && Array.isArray(t.skillCategories) && t.skillCategories.length > 0) ? t.skillCategories : null;
    var tk = window._categoryAxisTokens(cat, skillRef);
    if (tk.gender !== 'misto') return true;
    if (window._isMistoObrigatorio(cat, t)) return true;
    var tally = window._categoryGenderTally(cat, parts);
    return tally.unknown === 0 && tally.fem > 0 && tally.fem === tally.masc;
};

// Perfis são PRÉ-REQUISITO desta decisão: sem eles, todo mundo é "gênero desconhecido"
// e a tag some mesmo num misto legitimamente 1:1. O detalhe do torneio já carrega os
// perfis dos inscritos; a dashboard não. Então carrega SÓ os uids da(s) categoria(s)
// mista(s) não obrigatória(s) — uma vez por torneio, cache global — e re-renderiza
// quando chegam. Sem Firestore (ou sem nada novo pra carregar) não re-renderiza: seria
// laço infinito numa tela que já é sensível a re-render (project_dashboard_no_rerender).
function _ensureMistoGenderProfiles(t, uidsNeeded) {
    if (!uidsNeeded || uidsNeeded.length === 0) return;
    if (typeof window._preloadUserProfiles !== 'function') return;
    if (!(window.FirestoreDB && window.FirestoreDB.db)) return;
    var key = '_mistoGenderProf_' + (t.id || t.tournamentId || 'x');
    if (window[key]) return;
    window[key] = true;
    window._preloadUserProfiles(uidsNeeded).then(function() {
        window[key] = false;
        var got = uidsNeeded.filter(function(u) { return !!(window._userProfileCache && window._userProfileCache[u]); }).length;
        if (!got) return;   // nada entrou no cache → re-render não mudaria nada
        var h = (window.location && window.location.hash) || '';
        if ((h === '' || h.indexOf('#dashboard') === 0) && typeof window._dashRerender === 'function') { try { window._dashRerender(); } catch (e) {} }
        else if (typeof window._softRefreshView === 'function') { try { window._softRefreshView(); } catch (e) {} }
    }).catch(function() { window[key] = false; });
}

// Shared source for the category card and the tournament configuration summary.
// Null means the roster is unavailable or its category labels are intentionally hidden.
window._getTournamentCategoryCounts = function(t) {
    if (!t || t._resumo === true || !t.participants ||
        !window._showTournamentCategoryLabels(t)) return null;
    var cats = window._getTournamentCategories(t);
    var sorted = window._sortCategoriesBySkillOrder(cats, t.skillCategories);
    var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants);
    var counts = {};
    sorted.forEach(function(c) { counts[c] = 0; });
    parts.forEach(function(p) {
        if (typeof p !== 'object' && typeof p !== 'string') return;
        var pCats = window._getParticipantCategories(p);
        // Uma entrada de dupla ocupa duas inscrições. A etiqueta do torneio
        // informa pessoas, enquanto os cards de duplas informam equipes.
        var members = typeof window._entryTeamMembers === 'function' ? window._entryTeamMembers(p) : null;
        var peopleInEntry = members && members.length ? members.length : 1;
        pCats.forEach(function(pc) {
            if (counts.hasOwnProperty(pc)) counts[pc] += peopleInEntry;
        });
    });
    return { sorted: sorted, parts: parts, counts: counts };
};

// Build HTML showing category participant counts
window._buildCategoryCountHtml = function(t) {
    // Resumos leves não carregam o elenco completo para calcular cada categoria.
    // Mostram a contagem certificada pelo servidor, sem produzir falsos zeros.
    if (t && t._resumo === true) {
        if (t.requiresFullRead === true || t.competitorsCountVersion !== 2 ||
            typeof t.categoryCount !== 'number' || !isFinite(t.categoryCount)) return '';
        var summaryCategoryCount = t.categoryCount;
        return '<div class="tournament-category-count" style="margin-top:0.45rem;font-size:0.78rem;color:var(--text-muted);">🏷️ ' +
            summaryCategoryCount + ' ' + (summaryCategoryCount === 1 ? 'categoria' : 'categorias') + '</div>';
    }
    var categoryCounts = window._getTournamentCategoryCounts(t);
    if (!categoryCounts) return '';
    var sorted = categoryCounts.sorted;
    var parts = categoryCounts.parts;
    var counts = categoryCounts.counts;

    // v1.6.81: tag de gênero MISTO só sobrevive se disser a verdade (ver regra acima).
    // Antes de decidir, garante os perfis (gênero mora no perfil, resolvido por uid).
    var _mistoUids = [];
    sorted.forEach(function(c) {
        var _tk = window._categoryAxisTokens(c, (Array.isArray(t.skillCategories) && t.skillCategories.length) ? t.skillCategories : null);
        if (_tk.gender !== 'misto' || window._isMistoObrigatorio(c, t)) return;
        parts.forEach(function(p) {
            if (!p || typeof p !== 'object' || !window._participantInCategory(p, c)) return;
            var us = (typeof window._participantUids === 'function') ? window._participantUids(p) : (p.uid ? [p.uid] : []);
            us.forEach(function(u) {
                if (u && typeof u === 'string' && u.indexOf(' ') === -1 && !(window._userProfileCache && window._userProfileCache[u]) && _mistoUids.indexOf(u) === -1) _mistoUids.push(u);
            });
        });
    });
    if (_mistoUids.length) _ensureMistoGenderProfiles(t, _mistoUids);

    sorted = sorted.filter(function(c) { return window._categoryTagVisible(t, c, parts); });
    if (sorted.length === 0) return '';

    // Group by gender prefix for row layout
    var genderPrefixes = ['Fem', 'Masc', 'Misto Aleat.', 'Misto Obrig.'];
    var rows = []; // { displayPrefix, cats: [{name, display, count}] }
    var used = {};
    genderPrefixes.forEach(function(gp) {
        var rowCats = [];
        sorted.forEach(function(c) {
            if (used[c]) return;
            if (c.toLowerCase().startsWith(gp.toLowerCase())) {
                rowCats.push({ name: c, display: window._displayCategoryName(c), count: counts[c] || 0 });
                used[c] = true;
            }
        });
        if (rowCats.length > 0) {
            var displayPrefix = gp.replace(/\s*Aleat\./, '').replace(/\s*Obrig\./, '');
            // Merge Misto rows if both exist
            var existingMisto = null;
            for (var r = 0; r < rows.length; r++) {
                if (rows[r].displayPrefix === 'Misto') { existingMisto = rows[r]; break; }
            }
            if (displayPrefix === 'Misto' && existingMisto) {
                existingMisto.cats = existingMisto.cats.concat(rowCats);
            } else {
                rows.push({ displayPrefix: displayPrefix, cats: rowCats });
            }
        }
    });
    // Any ungrouped
    sorted.forEach(function(c) {
        if (!used[c]) {
            rows.push({ displayPrefix: '', cats: [{ name: c, display: c, count: counts[c] || 0 }] });
            used[c] = true;
        }
    });

    if (rows.length === 0) return '';

    // v4.0.55: mesma tarja de leitura das caixas irmãs (window._photoReadBox).
    var _catRb = (typeof window._photoReadBox === 'function') ? window._photoReadBox() : { bg: 'rgba(0,0,0,0.40)', border: 'rgba(255,255,255,0.10)' };
    var html = '<div style="display:flex;flex-direction:column;gap:4px;margin-top:6px;">';
    rows.forEach(function(row) {
        html += '<div style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;">';
        row.cats.forEach(function(cat) {
            // v4.0.54: fundo OPACO + blur — a pílula fica sobre a foto de capa; fundo
            // translúcido deixava a foto vazar e o label indigo ilegível.
            html += '<div style="display:inline-flex;align-items:center;gap:4px;background:' + window._spCor(_catRb.bg, 'background') + ';backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);border:1px solid ' + window._spCor(_catRb.border, 'borda') + ';padding:3px 9px;border-radius:10px;">' +
                '<span style="font-size:0.65rem;font-weight:700;color:var(--sp-c-c7cdfb,#c7cdfb);">' + cat.display + '</span>' +
                '<span style="font-size:0.75rem;font-weight:800;color:#ffffff;">' + cat.count + '</span>' +
                '</div>';
        });
        html += '</div>';
    });
    html += '</div>';
    return html;
};

// Estimated tournament duration
window._buildTimeEstimation = function(t, opts) {
  // A CAIXA completa só aparece sem data/hora de fim (se há endDate, o término já
  // é conhecido — estimar seria redundante). Mas o modo {dataOnly} (linha compacta
  // "Previsão de duração" abaixo da regressiva) IGNORA esse gate: a previsão pelos
  // inscritos é útil mesmo com endDate definido (ex.: bater o real com o planejado).
  if (t.endDate && !(opts && opts.dataOnly)) return '';
  // v0.16.82: Liga não tem duração estimada — formato é uma "temporada
  // contínua" com sorteios automáticos a cada N dias, não um evento de
  // duração fixa. Mostrar simulação de partidas é enganoso. Pedido do
  // usuário: "quando o campeonato for liga vamos ocultar a sessao duração
  // estimada que não faz sentido em ligas."
  // A duração é propriedade do plano da primeira fase. Depois da projeção
  // canônica, `t.format` pode continuar apenas como rótulo histórico do
  // torneio e não pode esconder/forjar esta estimativa.
  // A organização vê a previsão da configuração que salvou na edição, mesmo
  // enquanto a validação do sorteio ainda impede promovê-la ao formato ativo.
  // Para os demais leitores, a ficha pública continua usando somente o root.
  var previewDraft=!!(t.editorDraftV1?.fmt2 && t.status!=='finished' &&
    !t.sorteioDrawId && !t.drawTimestamp &&
    window._isUserOrgOrCoHost?.(t,window.AppStore?.currentUser));
  var estimateSource=previewDraft
    ? Object.assign({},t,t.editorDraftV1.fields || {},{fmt2:t.editorDraftV1.fmt2}) : t;
  var canonicalEstimate=window.ScoreplacePhaseGridPlan?.estimateOperation?.(estimateSource,window);
  if(previewDraft && canonicalEstimate && !canonicalEstimate.error)
    canonicalEstimate=Object.assign({},canonicalEstimate,{editorPreview:true});
  if(canonicalEstimate) {
    if(opts?.dataOnly) return canonicalEstimate;
    return canonicalEstimate.error ? '' : (window._buildDurationForecast?.(t) || '');
  }
  var phase0 = Array.isArray(t.phases) ? t.phases[0] : null;
  var hasCanonicalPhase = !!(phase0 && phase0.kind);
  var isLigaFmt = hasCanonicalPhase
    ? (phase0.kind === 'classification' && (!phase0.classification || phase0.classification.structure !== 'groups'))
    : ((typeof window._isLigaFormat === 'function')
      ? window._isLigaFormat(t)
      : (t.format === 'Liga' || t.format === 'Ranking'));
  if (isLigaFmt) return '';

  var format = t.format || 'Eliminatórias';
  if (hasCanonicalPhase) {
    if (phase0.kind === 'elimination') {
      format = phase0.elimination && phase0.elimination.bracketType === 'double'
        ? 'Dupla Eliminatória' : 'Eliminatórias Simples';
    } else if (phase0.kind === 'classification' && phase0.classification && phase0.classification.structure === 'groups') {
      var hasEliminationAfter = (t.phases || []).slice(1).some(function (phase) { return phase && phase.kind === 'elimination'; });
      format = hasEliminationAfter ? 'Fase de Grupos + Eliminatórias' : 'Fase de Grupos';
    }
  }
  var courts = Math.max(parseInt(t.courtCount) || 1, 1);
  // A agenda operacional ocupa a mesma quadra no instante em que a partida
  // anterior termina. `callTime` e `warmupTime` já pertencem à duração da
  // partida em `_minutosDaPartida`; acrescentar outro intervalo aqui criava uma
  // previsão mais longa que a própria grade publicada.
  // v2.0.74: `gameDuration` é o tempo POR SET (régua única `_minutosDaPartida`, em
  // sport-rules.js). A partida vale `× sets esperados` do formato, e cada FASE tem o
  // seu — por isso são DOIS tempos de slot e não um. Torneio de fase única usa o
  // mesmo nos dois e a conta não muda de forma.
  function _slotDaFase(i) {
    return window._minutosDaPartida(t, window._faseDoTorneio(t, i));
  }
  var timePerSlot = _slotDaFase(0);                                    // classificatória
  var timePerSlotElim = (window._isMultiPhase && window._isMultiPhase(t)) ? _slotDaFase(1) : timePerSlot;

  // Número de partidas por formato
  function calcMatches(n, fmt) {
    if (fmt === 'Eliminatórias' || fmt === 'Eliminatórias Simples') {
      /* ⛔ 2.1.41 — "sem 3o lugar" era uma OMISSÃO, não uma decisão. Relato do dono:
       * _"o que está errado é a estimativa de tempo considerando o número errado de jogos"_.
       * A chave de 4 times tem QUATRO jogos — 2 semis, a final e o 3º — e a caixa dizia 3.
       * O jogo existe, é jogado, ocupa quadra e tempo: fora da conta, ele subestima a
       * previsão do dia inteiro, que é para o que a caixa serve.
       * ⛔ E NÃO EXISTE MAIS FLAG PRA CONSULTAR. Ordem do dono: _"não existe razão motivo ou
       * circunstância para a disputa do 3º lugar ser ignorada"_ e _"isso é código morto,
       * acabe com essa merda que sempre regride nisso"_. Na 2.1.41 `elimThirdPlace` (escrita
       * em 2 lugares, lida em NENHUM), o setter `_f2Terceiro` (sem chamador) e as oito
       * condições `thirdPlace !== false` foram apagados. Eliminatória TEM disputa de 3º.
       * ⚠️ O `n >= 4` não é circunstância, é aritmética: com menos de 4 não existem dois
       * perdedores de semifinal pra disputá-la — o jogo não deixa de contar, ele não existe. */
      return (n - 1) + (n >= 4 ? 1 : 0);
    } else if (fmt === 'Dupla Elim.' || fmt === 'Dupla Eliminatória') {
      // Upper bracket: n-1, Lower bracket: ~n-1, Grand final: 1-2
      return Math.ceil(n * 2 - 1);
    } else if (fmt === 'Grupos + Elim.' || fmt === 'Fase de Grupos + Eliminatórias') {
      // Grupos (round robin dentro dos grupos) + eliminatória dos classificados
      var groupSize = 4;
      var numGroups = Math.max(Math.ceil(n / groupSize), 1);
      var perGroup = Math.ceil(n / numGroups);
      var groupMatches = numGroups * (perGroup * (perGroup - 1) / 2);
      var qualified = numGroups * 2; // top 2 de cada grupo
      var elimMatches = Math.max(qualified - 1, 0);
      return Math.round(groupMatches + elimMatches);
    } else if (fmt === 'Suíço' || fmt === 'Suíço Clássico') {
      var rounds = Math.ceil(Math.log2(Math.max(n, 2)));
      return rounds * Math.floor(n / 2);
    } else if (fmt === 'Liga' || fmt === 'Ranking' || window._isLigaFormat && window._isLigaFormat(t)) {
      return n * (n - 1) / 2;
    }
    return n - 1; // fallback
  }

  // Estimar duração em minutos considerando quadras paralelas
  function estimateDuration(n, fmt) {
    if (n < 2) return 0;
    var totalMatches = calcMatches(n, fmt);

    // Para eliminatórias, calcular por rodadas (mais realista)
    if (fmt === 'Eliminatórias' || fmt === 'Eliminatórias Simples') {
      var rounds = Math.ceil(Math.log2(n));
      var totalMin = 0;
      for (var r = 0; r < rounds; r++) {
        var matchesInRound = Math.ceil(n / Math.pow(2, r + 1));
        var slotsNeeded = Math.ceil(matchesInRound / courts);
        totalMin += slotsNeeded * timePerSlot;
      }
      return totalMin;
    }

    if (fmt === 'Dupla Elim.' || fmt === 'Dupla Eliminatória') {
      // Aproximação: ~2x da simples
      var roundsDE = Math.ceil(Math.log2(n)) * 2 + 1;
      var avgPerRound = Math.ceil(totalMatches / roundsDE);
      var totalMinDE = 0;
      for (var rd = 0; rd < roundsDE; rd++) {
        totalMinDE += Math.ceil(avgPerRound / courts) * timePerSlot;
      }
      return totalMinDE;
    }

    if (fmt === 'Grupos + Elim.' || fmt === 'Fase de Grupos + Eliminatórias') {
      var gSize = 4;
      var nGroups = Math.max(Math.ceil(n / gSize), 1);
      var pGroup = Math.ceil(n / nGroups);
      // Fase de grupos: rodadas round-robin dentro do grupo
      var groupRounds = pGroup - 1;
      var matchesPerGroupRound = Math.floor(pGroup / 2) * nGroups;
      var groupMin = 0;
      for (var gr = 0; gr < groupRounds; gr++) {
        groupMin += Math.ceil(matchesPerGroupRound / courts) * timePerSlot;
      }
      // Fase eliminatória
      var qual = nGroups * 2;
      var elimRounds = Math.ceil(Math.log2(Math.max(qual, 2)));
      var elimMin = 0;
      for (var er = 0; er < elimRounds; er++) {
        var mInR = Math.ceil(qual / Math.pow(2, er + 1));
        elimMin += Math.ceil(mInR / courts) * timePerSlotElim; // ← formato da fase 2
      }
      return groupMin + elimMin;
    }

    if (fmt === 'Suíço' || fmt === 'Suíço Clássico') {
      var swissRounds = Math.ceil(Math.log2(Math.max(n, 2)));
      var matchesPerRound = Math.floor(n / 2);
      var totalMinS = 0;
      for (var sr = 0; sr < swissRounds; sr++) {
        totalMinS += Math.ceil(matchesPerRound / courts) * timePerSlot;
      }
      return totalMinS;
    }

    // Liga/fallback: todas as partidas sequenciais com quadras paralelas
    var slots = Math.ceil(totalMatches / courts);
    return slots * timePerSlot;
  }

  // Formatar duração em horas e minutos
  function fmtDur(min) {
    if (min <= 0) return '—';
    var h = Math.floor(min / 60);
    var m = Math.round(min % 60);
    if (h === 0) return m + 'min';
    if (m === 0) return h + 'h';
    return h + 'h' + (m < 10 ? '0' : '') + m;
  }

  // Formatar hora de término estimada
  function fmtEndTime(startDateStr, durationMin) {
    if (!startDateStr) return '';
    try {
      var d = new Date(startDateStr);
      if (isNaN(d.getTime())) return '';
      // Só mostra se tem hora definida (contém 'T')
      if (!startDateStr.includes('T')) return '';
      d.setMinutes(d.getMinutes() + durationMin);
      return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }

  // Potências de 2 para simulação
  var powersOf2 = [8, 16, 32, 64];

  // Inscritos reais (contar pessoas individuais, não times)
  var parts = Array.isArray(t.participants) ? t.participants : (t.participants ? Object.values(t.participants) : []);
  // v1.3.168 (dono): unidade competitiva = EQUIPES EFETIVAS, nunca nº de entradas. Em duplas,
  // 31 pessoas = 14 equipes + 3 sem dupla → a chave é de 14 (solo sem dupla é pendência, não
  // competidor). Fonte ÚNICA: _diagnoseAll (o mesmo número dos painéis de resolução do sorteio).
  var unitCount = parts.length; // fallback: nº de entradas
  try {
    if (typeof window._diagnoseAll === 'function') {
      var _di = window._diagnoseAll(t);
      if (_di && _di.effectiveTeams > 0) unitCount = _di.effectiveTeams;
    }
  } catch (e) {}
  /* ⛔ 2.1.41 — O FALLBACK CONTAVA PESSOA COMO SE FOSSE TIME. Relato do dono, com print:
   * _"e de onde 8 part / 4 duplas daria 7 jogos? dá 4 jogos"_. Ele está certo: o torneio é
   * Duplas (2×2), e 8 inscritos são 4 times → eliminatória de 4 = 3 jogos + a disputa de 3º.
   * A caixa dizia 7 — a conta de uma chave de OITO.
   * ⭐ POR QUE O CAMINHO BOM NÃO PEGOU: `_diagnoseAll` devolve `effectiveTeams` contando as
   * duplas JÁ FORMADAS, e antes do sorteio não há nenhuma; caía no fallback, que é o nº de
   * ENTRADAS. Num torneio individual entrada = competidor e estava certo; num de duplas, não.
   * ⛔ Não é uma segunda fórmula de resolução: só a queda passa a respeitar o `teamSize`.
   * Dupla já formada conta 1; o resto se agrupa de `teamSize` em `teamSize`. */
  var _ts = Math.max(1, Number(t.teamSize) || 1);
  if (_ts > 1 && unitCount === parts.length) {
    var _ehDupla = function (p) {
      if (typeof p === 'string') return p.indexOf(' / ') !== -1;
      if (!p || typeof p !== 'object') return false;
      if (Array.isArray(p.participants) && p.participants.length > 1) return true;
      return !!((p.p1Uid || p.p1Name) && (p.p2Uid || p.p2Name));
    };
    var _times = 0, _avulsos = 0;
    parts.forEach(function (p) { if (_ehDupla(p)) _times++; else _avulsos++; });
    unitCount = _times + Math.floor(_avulsos / _ts);
  }
  var realCount = 0;
  parts.forEach(function(p) {
    if (typeof p === 'object' && p !== null && Array.isArray(p.participants)) {
      realCount += p.participants.length;
    } else {
      var pStr = window._pName(p);
      if (pStr.includes('/')) {
        realCount += pStr.split('/').filter(function(n) { return n.trim().length > 0; }).length;
      } else {
        realCount++;
      }
    }
  });
  // Use the same canonical identity merge as the public "Inscritos" stat.
  // Materialized duplas and legacy individual projections can otherwise make
  // the duration summary count the same 128 people twice.
  try {
    if (typeof window._countCompetitors === 'function') {
      var _canonicalPeople = window._countCompetitors(t).people;
      if (typeof _canonicalPeople === 'number' && _canonicalPeople >= 0) realCount = _canonicalPeople;
    }
  } catch (e) {}

  /* REGRESSÃO NEON (29/set/2026): a previsão não pode usar apenas as duplas
   * já formadas. Em uma grade por equipes, capacidade + categorias + jogos por
   * equipe são o plano contratado e precisam entrar antes do sorteio/importação.
   * A conta replica a grade do criador: grupo par G, J jogos/equipe = G×J÷2
   * confrontos e J rodadas; categorias Fem/Masc são blocos distintos de agenda. */
  function _teamSchedulePlan() {
    var phase = Array.isArray(t.phases) ? t.phases.filter(function(p) { return p && p.teamCompetition && p.teamCompetition.enabled; })[0] : null;
    var tc = (phase && phase.teamCompetition) || (t.fmt2 && t.fmt2.teamCompetition) || t.teamCompetition;
    var sch = tc && tc.schedule;
    if (!tc || !tc.enabled || !sch) return null;
    var groupSize = Math.max(2, Math.floor(Number(sch.teamsPerGroup) || 0));
    // A agenda pertence à DUPLA que entra em quadra. `gamesPerTeam` é lido
    // somente para torneios anteriores à configuração explícita.
    var games = Math.max(1, Math.floor(Number(sch.gamesPerPair || sch.gamesPerTeam) || 0));
    if (!groupSize || !games) return null;
    games = Math.min(games, groupSize - 1);
    var cats = (Array.isArray(t.combinedCategories) ? t.combinedCategories : (Array.isArray(t.categories) ? t.categories : [])).filter(Boolean);
    var catCount = Math.max(1, cats.length);
    var people = Math.max(realCount, Math.floor(Number(t.maxParticipants) || 0));
    var declaredTeamCount = Math.max(0, Math.floor(Number(tc.teamCount) || 0));
    var teams = declaredTeamCount || Math.floor(people / _ts);
    if (teams < 2) return null;
    var pairsByCategory = sch.pairsPerTeamByCategory && typeof sch.pairsPerTeamByCategory === 'object' ? sch.pairsPerTeamByCategory : {};
    var gamesByCategory = sch.gamesPerPairByCategory && typeof sch.gamesPerPairByCategory === 'object' ? sch.gamesPerPairByCategory : {};
    function gamesForCategory(category) {
      return Math.min(groupSize - 1, Math.max(1, Math.floor(Number(gamesByCategory[category]) || games)));
    }
    function groupMatches(n, gamesForGroup) {
      if (n < 2) return 0;
      if (n % 2 && gamesForGroup % 2) return n * (n - 1) / 2;
      return n % 2 ? Math.floor(n / 2) * (gamesForGroup + 1) : n * gamesForGroup / 2;
    }
    function matchesForCategory(category) {
      var pairsPerTeam = Math.max(1, Math.floor(Number(pairsByCategory[category]) || 1));
      var categoryGames = gamesForCategory(category);
      // Documento legado não declarou times nem cotas: conserva a divisão igual
      // histórica pela quantidade de categorias. Configuração nova, ao contrário,
      // declara os times e calcula cada categoria pela sua própria cota.
      var units = declaredTeamCount ? teams * pairsPerTeam : Math.floor(teams / catCount);
      var full = Math.floor(units / groupSize), rest = units % groupSize;
      return full * groupMatches(groupSize, categoryGames) + groupMatches(rest, categoryGames);
    }
    var categoryMatches = {};
    cats.forEach(function (cat) { categoryMatches[cat] = matchesForCategory(cat); });
    if (!Object.keys(categoryMatches).some(function (cat) { return categoryMatches[cat] > 0; })) return null;
    var buckets = {};
    cats.forEach(function(cat) {
      var s = String(cat).toLowerCase();
      var k = /^(fem|femin)/.test(s) ? 'fem' : (/^(masc|mascul)/.test(s) ? 'masc' : 'geral');
      buckets[k] = (buckets[k] || 0) + 1;
    });
    if (!cats.length) buckets.geral = 1;
    var minutes;
    if (!declaredTeamCount) {
      // Leitor de compatibilidade: o documento antigo não tinha times nem
      // cotas, portanto mantém exatamente a previsão por rodadas que já estava
      // publicada. A regra nova só entra quando o organizador a declara.
      var legacyPerCategory = Math.floor(teams / catCount);
      var legacyFull = Math.floor(legacyPerCategory / groupSize), legacyRest = legacyPerCategory % groupSize;
      var legacyRounds = (groupSize % 2 && games % 2) ? groupSize - 1 : (groupSize % 2 ? games + 1 : games);
      minutes = Object.keys(buckets).reduce(function(total, k) {
        var perRound = buckets[k] * (legacyFull * Math.floor(groupSize / 2) + Math.floor(legacyRest / 2));
        return total + legacyRounds * Math.ceil(perRound / courts) * timePerSlot;
      }, 0);
    } else {
      // Cada bloco (Fem/Masc, quando houver) é uma parte da agenda. O organizador
      // pode preencher quadras misturando categorias no mesmo horário; portanto a
      // conta é pelo total de jogos do bloco / quadras, sem inventar respiros entre
      // rodadas. A grade Neon 4 duplas por time, 3 jogos por dupla, 6 quadras e
      // 35min resulta em 48 jogos → 8 janelas → 22h40.
      minutes = Object.keys(buckets).reduce(function(total, k) {
        var bucketMatches = cats.filter(function (cat) {
          var s = String(cat).toLowerCase();
          var key = /^(fem|femin)/.test(s) ? 'fem' : (/^(masc|mascul)/.test(s) ? 'masc' : 'geral');
          return key === k;
        }).reduce(function(sum, cat) { return sum + (categoryMatches[cat] || 0); }, 0);
        return total + Math.ceil(bucketMatches / courts) * timePerSlot;
      }, 0);
    }
    var totalMatches = Object.keys(categoryMatches).reduce(function(sum, cat) { return sum + categoryMatches[cat]; }, 0);
    var categoryMatchValues = Object.keys(categoryMatches).map(function (category) { return categoryMatches[category]; });
    var sharedMatchesPerCategory = categoryMatchValues.length && categoryMatchValues.every(function (value) {
      return value === categoryMatchValues[0];
    }) ? categoryMatchValues[0] : null;
    // `unitCount` is the number of organizer teams in this schedule, not the
    // number of playing pairs. Keep them separate in the public summary.
    return { realCount: people, unitCount: teams, pairCount: _ts === 2 ? Math.floor(people / 2) : 0, format: format,
      matches: totalMatches, minutes: minutes,
      categories: catCount, teamsPerCategory: teams,
      matchesPerCategory: sharedMatchesPerCategory,
      categoryMatches: categoryMatches, bucketCount: Object.keys(buckets).length,
      gamesPerPair: games, gamesPerTeam: games, gamesPerPairByCategory: gamesByCategory };
  }
  var _teamPlan = _teamSchedulePlan();

  // v1.3.2: modo "dataOnly" — devolve só os números do cenário REAL (nº atual de
  // inscritos), sem HTML, pra alimentar a linha compacta _buildDurationForecast
  // logo abaixo da regressiva. FONTE ÚNICA das fórmulas — não duplicar noutro lugar.
  if (opts && opts.dataOnly) {
    if (_teamPlan) return _teamPlan;
    if (unitCount < 2) return null;
    return { realCount: realCount, unitCount: unitCount, format: format,
             matches: calcMatches(unitCount, format), minutes: estimateDuration(unitCount, format) };
  }

  // Verificar se formato é Liga com muitos jogadores (seria longo demais)
  var isLiga = window._isLigaFormat && window._isLigaFormat(t);
  if (isLiga && unitCount > 20) {
    // Liga com muitos jogadores: muitas rodadas, estimativa perde sentido prático
    // Só mostra nota informativa
  }

  // Construir linhas de simulação — ordem crescente de participantes
  // com inscritos reais posicionados entre a potência inferior e superior
  var rows = [];

  // Linhas para potências de 2
  powersOf2.forEach(function(n) {
    if (n === realCount) return; // será incluído como "inscritos"
    var dur = estimateDuration(n, format);
    var endTime = fmtEndTime(t.startDate, dur);
    rows.push({
      n: n,
      label: n + ' inscritos',
      duration: fmtDur(dur),
      endTime: endTime,
      matches: calcMatches(n, format),
      highlight: false
    });
  });

  // Linha com inscritos reais (se houver 2+)
  if (unitCount >= 2) {
    var durReal = estimateDuration(unitCount, format);
    var endTimeReal = fmtEndTime(t.startDate, durReal);
    rows.push({
      n: realCount,
      label: realCount + ' inscritos',
      duration: fmtDur(durReal),
      endTime: endTimeReal,
      matches: calcMatches(unitCount, format),
      highlight: true
    });
  }

  // Sort ascending by participant count
  rows.sort(function(a, b) { return a.n - b.n; });

  if (rows.length === 0) return '';

  // Montar HTML
  var courtsLabel = courts > 1 ? _t('cat.nCourtsLabel', {n: courts}) : _t('cat.oneCourtLabel');
  // v4.0.55: usa a MESMA tarja de leitura das caixas irmãs (local, datas) — o
  // helper canônico window._photoReadBox() (tema-aware: escuro=rgba(0,0,0,0.40),
  // claro=rgba(30,41,59,0.72)) + blur. Antes (v4.0.54) eu pus um escuro próprio
  // (0.92) que ficou MAIS escuro que os demais box. Agora fica idêntico.
  var _estRb = (typeof window._photoReadBox === 'function') ? window._photoReadBox() : { bg: 'rgba(0,0,0,0.40)', fg: '#e2e8f0', border: 'rgba(255,255,255,0.10)' };
  var html = '<div style="margin-top: 8px; padding: 10px 14px; background: ' + window._spCor(_estRb.bg, 'background') + '; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); border: 1px solid ' + window._spCor(_estRb.border, 'borda') + '; border-radius: 12px;">';
  html += '<div style="display:flex; align-items:center; gap:8px; margin-bottom:8px; flex-wrap:wrap;">';
  html += '<span style="font-size:1.1rem;">⏱️</span>';
  html += '<span style="font-size:0.8rem; font-weight:800; color:var(--sp-c-c7cdfb,#c7cdfb); text-transform:uppercase; letter-spacing:0.5px;">' + _t('cat.estimatedDuration') + '</span>';
  html += '<span style="font-size:0.65rem; color:var(--sp-c-cbd5e1,#cbd5e1);">(' + gameDur + 'min/partida · ' + courtsLabel + ')</span>';
  html += '</div>';

  html += '<div style="display:flex; flex-direction:column; gap:4px;">';
  rows.forEach(function(r) {
    var bg = r.highlight ? 'rgba(59,130,246,0.22)' : 'rgba(255,255,255,0.07)';
    var border = r.highlight ? '1px solid rgba(96,165,250,0.55)' : '1px solid var(--sp-b-255-255-255-01,rgba(255,255,255,0.1))';
    var labelColor = r.highlight ? '#93c5fd' : '#e2e8f0';
    var durColor = r.highlight ? '#ffffff' : '#f1f5f9';
    html += '<div style="display:flex; align-items:center; gap:8px; padding:6px 10px; background:' + window._spCor(bg, 'background') + '; border:' + border + '; border-radius:8px; flex-wrap:wrap;">';
    html += '<span style="font-size:0.78rem; font-weight:700; color:' + window._spCor(labelColor, 'color') + '; min-width:110px;">' + r.label + '</span>';
    html += '<span style="font-size:0.78rem; color:var(--sp-c-aab4c5,#aab4c5);">' + r.matches + ' ' + _t('cat.matchesSuffix') + '</span>';
    html += '<span style="font-size:0.85rem; font-weight:800; color:' + window._spCor(durColor, 'color') + '; margin-left:auto;">' + r.duration + '</span>';
    if (r.endTime) {
      html += '<span style="font-size:0.72rem; font-weight:600; color:var(--sp-c-bcc6f9,#bcc6f9);">' + _t('cat.endTimePrefix') + r.endTime + '</span>';
    }
    html += '</div>';
  });
  html += '</div>';
  html += '</div>';
  return html;
};

// v1.3.2: caixa "Estimativa de duração" — LOGO ABAIXO da regressiva na dashboard
// e no detalhe. Layout (v1.3.4): título na 1ª linha; na 2ª, "(X participantes /
// Y jogos)" à esquerda e a duração em DD:HH:MM à direita. Mostra só o cenário
// REAL (nº atual de inscritos), sem as simulações 8/16/32/64 da caixa completa.
// Reaproveita _buildTimeEstimation(t,{dataOnly}) como fonte única das fórmulas.
// Auto-oculta: Liga / menos de 2 unidades (endDate NÃO oculta — ver dataOnly).
window._buildDurationForecast = function(t) {
  try {
    var d = (typeof window._buildTimeEstimation === 'function')
      ? window._buildTimeEstimation(t, { dataOnly: true })
      : null;
    if (!d || !(d.minutes > 0)) return '';
    var min = d.minutes;
    // ENCERRADO mostra a duração REAL (não estimativa): do 1º jogo iniciado ao último
    // jogo com resultado. W.O. conta como jogo concluído (tem resultAt ao ser declarado).
    // Pedido do dono: "em torneios encerrados não deve ter estimativa de duração; deve ter
    // o tempo que o torneio efetivamente durou".
    function _actualDurationMinutes(tt) {
      try {
        var ms = (typeof window._collectAllMatches === 'function')
          ? (window._collectAllMatches(tt) || []) : (tt.matches || []);
        var _ms = function(v){ if (v == null || v === '') return null; var n = (typeof v === 'number') ? v : new Date(v).getTime(); return isNaN(n) ? null : n; };
        var lo = null, hi = null;
        ms.forEach(function(m){
          if (!m) return;
          [_ms(m.startedAt), _ms(m.resultAt)].forEach(function(x){
            if (x != null) { if (lo == null || x < lo) lo = x; if (hi == null || x > hi) hi = x; }
          });
        });
        // Fim = ÚLTIMO JOGO (maior resultAt), não o carimbo de status 'finished' —
        // mesmo cânone da barra rica em tournaments-utils. finishedAt/startDate só
        // entram como fallback quando não há timestamp de jogo nenhum.
        if (hi == null) { var fin = _ms(tt.finishedAt); if (fin != null) hi = fin; }
        var start = (lo != null) ? lo : _ms(tt.startedAt || tt.startDate);
        if (start == null || hi == null || hi < start) return null;
        return Math.round((hi - start) / 60000);
      } catch (e) { return null; }
    }
    var _isFin = !!(t && t.status === 'finished');
    var _titleLbl = 'Estimativa de duração total';
    if (d.editorPreview) _titleLbl = 'Estimativa da edição';
    if (_isFin) {
      _titleLbl = 'Duração';
      var _actMin = _actualDurationMinutes(t);
      if (_actMin != null && _actMin >= 0) min = _actMin;
    }
    // Duração em DD:HH:MM (dias:horas:minutos), zero-padded.
    function _p2(x) { return (x < 10 ? '0' : '') + x; }
    var dd = Math.floor(min / 1440);
    var hh = Math.floor((min % 1440) / 60);
    var mm = Math.round(min % 60);
    // Card público: apenas as quatro medidas canônicas do torneio por times.
    // Ex.: 96 participantes · 48 duplas · 8 times · 96 jogos.
    var _summary = [d.realCount + (d.realCount === 1 ? ' participante' : ' participantes')];
    var _teamSize = Math.max(1, Number(t.teamSize) || 1);
    var _pairs = d.pairCount == null ? d.unitCount : d.pairCount;
    if (_teamSize === 2 && _pairs) _summary.push(_pairs + (_pairs === 1 ? ' dupla' : ' duplas'));
    else if (!d.teamsPerCategory && d.unitCount && d.unitCount !== d.realCount) _summary.push(d.unitCount + (d.unitCount === 1 ? ' time' : ' times'));
    if (d.teamsPerCategory) _summary.push(d.teamsPerCategory + (d.teamsPerCategory === 1 ? ' time' : ' times'));
    _summary.push(d.matches + (d.matches === 1 ? ' jogo' : ' jogos'));
    var partsLbl = _summary.join(' · ');
    var stagesLbl = Array.isArray(d.phaseMatches) && d.phaseMatches.length > 1
      ? d.phaseMatches.map(function(stage){ return stage.matches+' '+(stage.matches===1?'jogo':'jogos')+' '+stage.label; }).join(' + ')
      : '';
    var rb = (typeof window._photoReadBox === 'function')
      ? window._photoReadBox()
      : { bg: 'rgba(0,0,0,0.5)', fg: '#f1f5f9', border: 'rgba(255,255,255,0.12)' };
    // Segmento DD/HH/MM: rótulo menor em cima (dias/horas/min), número maior embaixo.
    var _seg = function(lbl, val) {
      return '<div style="display:flex;flex-direction:column;align-items:center;line-height:1.05;">' +
        '<span style="font-size:0.55rem;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;opacity:0.62;color:' + rb.fg + ' !important;">' + lbl + '</span>' +
        '<span style="font-size:1.2rem;font-weight:900;color:' + rb.fg + ' !important;font-variant-numeric:tabular-nums;">' + _p2(val) + '</span>' +
      '</div>';
    };
    var _colon = '<span style="font-size:1.2rem;font-weight:900;opacity:0.4;color:' + rb.fg + ' !important;">:</span>';
    // Título + "(participantes/jogos)" empilhados e colados à esquerda; bloco de
    // tempo DD:HH:MM centralizado ocupando as 2 linhas à direita.
    return '<div style="margin-top:6px;padding:8px 14px;background:' + window._spCor(rb.bg, 'background') + ';backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);border:1px solid ' + window._spCor(rb.border, 'borda') + ';border-radius:12px;">' +
      '<div style="display:flex;align-items:center;gap:12px;">' +
        '<div style="display:flex;flex-direction:column;min-width:0;">' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<span style="font-size:1.1rem;flex-shrink:0;">⏱️</span>' +
            '<span style="font-size:0.95rem;font-weight:800;color:' + rb.fg + ' !important;">' + _titleLbl + '</span>' +
          '</div>' +
          '<span style="font-size:0.72rem;font-weight:600;opacity:0.82;color:' + rb.fg + ' !important;">' + partsLbl + '</span>' +
          (stagesLbl ? '<span style="font-size:0.68rem;font-weight:600;opacity:0.72;color:' + rb.fg + ' !important;">' + stagesLbl + '</span>' : '') +
        '</div>' +
        '<div style="margin-left:auto;display:flex;align-items:flex-end;gap:6px;flex-shrink:0;">' +
          _seg('dias', dd) + _colon + _seg('horas', hh) + _colon + _seg('min', mm) +
        '</div>' +
      '</div>' +
    '</div>';
  } catch (e) { return ''; }
};

// Open category manager modal
// v1.3.12-beta: Category Manager convertido pra page-route #categorias/<tId>.
// Padrão centralizado: topbar visível, _renderBackHeader, hamburger funcional.
// Compat: _openCategoryManager(tId) virou wrapper que navega pra hash.
window._openCategoryManager = function(tId) {
    window.location.hash = '#categorias/' + tId;
};

// Renderer canonical chamado pelo router. Contém toda a lógica de drag/drop,
// detail view, mesclagem etc. Detail view (clicar num card) continua como
// modal-overlay porque é transiente — perfeito caso de uso pra overlay.
window.renderCategoryManagerPage = function(container, tId) {
    if (!container) return;
    var modalId = 'cat-manager-modal';

    function editableTournament(isOpening) {
        var t = window._findTournamentById(tId);
        if (t && (t.status === 'finished' || t._finished === true)) {
            if (isOpening || window.location.hash === '#categorias/' + tId)
                window.location.replace('#tournaments/' + tId);
            return null;
        }
        return t;
    }
    if (!editableTournament(true)) return;

    // ---- Main view: category overview ----
    var _renderModal = function() {
        // Always re-read fresh data from AppStore (fixes stale closure after sync)
        var t = editableTournament();
        if (!t) return;
        var categories = window._sortCategoriesBySkillOrder(window._getTournamentCategories(t).slice(), t.skillCategories);
        var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];

        // Count participants per category & find uncategorized
        // A participant can belong to multiple categories (non-exclusive)
        var catCounts = {};
        var catPartsMap = {};
        categories.forEach(function(c) { catCounts[c] = 0; catPartsMap[c] = []; });
        var uncategorized = [];
        parts.forEach(function(p, idx) {
            var pName = typeof p === 'string' ? p : (p.displayName || p.name || '');
            var pCats = window._getParticipantCategories(p);
            var hasValidCat = false;
            pCats.forEach(function(pc) {
                if (categories.indexOf(pc) !== -1) {
                    catCounts[pc] = (catCounts[pc] || 0) + 1;
                    catPartsMap[pc].push({ name: pName, idx: idx, p: p });
                    hasValidCat = true;
                }
            });
            if (!hasValidCat) {
                uncategorized.push({ name: pName, idx: idx, p: p });
            }
        });

        // Group categories by gender prefix for row layout
        var genderPrefixes = ['Fem', 'Masc', 'Misto Aleat.', 'Misto Obrig.'];
        var catRows = []; // Array of { prefix, cats: [cat names] }
        var usedCats = {};
        genderPrefixes.forEach(function(prefix) {
            var rowCats = categories.filter(function(c) {
                return c.toLowerCase().startsWith(prefix.toLowerCase());
            });
            if (rowCats.length > 0) {
                catRows.push({ prefix: prefix, cats: rowCats });
                rowCats.forEach(function(c) { usedCats[c] = true; });
            }
        });
        // Any categories that don't match a gender prefix go in their own row
        var otherCats = categories.filter(function(c) { return !usedCats[c]; });
        if (otherCats.length > 0) {
            catRows.push({ prefix: '', cats: otherCats });
        }

        // Determine which categories are merged:
        // 1. Has mergeHistory entry
        // 2. Name contains "/" (e.g., "Fem A/B")
        // 3. Name is a bare gender prefix when skill categories exist (e.g., "Masc" when skillCats has A,B,C,D)
        var mergedCatSet = {};
        (t.mergeHistory || []).forEach(function(mh) {
            mergedCatSet[mh.mergedName] = true;
        });
        var _skillCats = t.skillCategories || [];
        var _genderPrefixList = ['Fem', 'Masc', 'Misto Aleat.', 'Misto Obrig.'];
        categories.forEach(function(cat) {
            if (mergedCatSet[cat]) return; // already marked
            // Contains "/" → result of a merge
            if (cat.indexOf('/') !== -1) {
                mergedCatSet[cat] = true;
                return;
            }
            // Bare prefix when skill categories exist → all skills were merged
            if (_skillCats.length > 0) {
                var isBarePrefix = _genderPrefixList.some(function(gp) {
                    return cat === gp;
                });
                if (isBarePrefix) {
                    mergedCatSet[cat] = true;
                }
            }
        });

        // Build category rows HTML — show participants inside cards as draggable chips
        var catRowsHtml = catRows.map(function(row) {
            var cardsHtml = row.cats.map(function(cat) {
                var count = catCounts[cat] || 0;
                var catEsc = cat.replace(/\\/g, '\\\\').replace(/"/g, '&quot;').replace(/'/g, "\\'");
                var catDisplay = window._displayCategoryName(cat);
                var isMerged = !!mergedCatSet[cat];
                // Unmerge icon — top-right corner, only for merged categories
                var unmergeIcon = isMerged && !_isCanonicalCategoryRoster(t)
                    ? '<div class="cat-unmerge-btn" data-unmerge-cat="' + catEsc + '" title="Desmesclar" style="position:absolute;top:3px;right:3px;width:20px;height:20px;border-radius:50%;background:rgba(239,68,68,0.15);display:flex;align-items:center;justify-content:center;cursor:pointer;transition:all 0.2s;z-index:2;" onmouseenter="this.style.background=\'rgba(239,68,68,0.35)\'" onmouseleave="this.style.background=\'rgba(239,68,68,0.15)\'">' +
                      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2.5" stroke-linecap="round"><path d="M16 3h5v5M8 3H3v5M16 21h5v-5M8 21H3v-5"/></svg>' +
                      '</div>'
                    : '';
                // Delete button — only visible on empty categories
                var delRight = isMerged ? '27px' : '3px';
                var deleteBtn = count === 0
                    ? '<div class="cat-delete-btn" data-cat="' + catEsc + '" title="Excluir categoria" style="position:absolute;top:3px;right:' + delRight + ';width:20px;height:20px;border-radius:50%;background:rgba(239,68,68,0.15);display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:1rem;line-height:1;color:var(--sp-c-f87171,#f87171);font-weight:700;z-index:2;" onmouseenter="this.style.background=\'rgba(239,68,68,0.35)\'" onmouseleave="this.style.background=\'rgba(239,68,68,0.15)\'">×</div>'
                    : '';
                // Participant chips inside the card
                var catParts = catPartsMap[cat] || [];
                var chipsHtml = catParts.map(function(item) {
                    var pNameSafe = typeof window._safeHtml === 'function' ? window._safeHtml(item.name) : item.name;
                    return '<div class="cat-mgr-participant-in-cat" draggable="true" data-pidx="' + item.idx + '" data-sourcecat="' + catEsc + '" ' +
                        'style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border-radius:6px;background:rgba(99,102,241,0.15);border:1px solid rgba(99,102,241,0.3);cursor:grab;font-size:0.78rem;font-weight:500;color:var(--text-bright);touch-action:none;white-space:nowrap;">' +
                        '<span style="font-size:0.65rem;opacity:0.7;">👤</span>' + pNameSafe + '</div>';
                }).join('');
                var emptyLabel = count === 0
                    ? '<div style="font-size:0.72rem;color:var(--text-muted);font-style:italic;padding:2px 0;">nenhum inscrito</div>'
                    : '';
                var prRight = (isMerged || count === 0) ? '44px' : '8px';
                return '<div class="cat-mgr-card" draggable="' + (!_isCanonicalCategoryRoster(t)) + '" data-cat="' + catEsc + '" ' +
                    'style="position:relative;display:inline-flex;flex-direction:column;align-items:flex-start;padding:10px 14px;border-radius:12px;background:rgba(99,102,241,0.08);border:2px solid rgba(99,102,241,0.2);cursor:default;transition:border-color 0.2s;min-width:120px;">' +
                    unmergeIcon + deleteBtn +
                    '<div style="font-weight:700;font-size:0.8rem;color:var(--sp-c-818cf8,#818cf8);white-space:nowrap;margin-bottom:6px;padding-right:' + prRight + ';">' + catDisplay + '</div>' +
                    '<div style="display:flex;flex-wrap:wrap;gap:4px;">' + chipsHtml + '</div>' +
                    emptyLabel +
                    '</div>';
            }).join('');
            return '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:10px;">' + cardsHtml + '</div>';
        }).join('');

        // Uncategorized participants HTML — below categories
        var uncatHtml = '';
        if (uncategorized.length > 0) {
            var tSportForDiag = t.sport ? String(t.sport).trim() : null;
            var uncatCards = uncategorized.map(function(u) {
                return '<div class="cat-mgr-participant" draggable="true" data-pidx="' + u.idx + '" ' +
                    'style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:8px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);cursor:grab;font-size:0.85rem;font-weight:500;color:var(--sp-c-fca5a5,#fca5a5);touch-action:none;">' +
                    '<span style="font-size:0.7rem;">👤</span> ' + window._safeHtml(u.name || 'Sem nome') +
                    '</div>';
            }).join('');
            // Build diagnostic rows: show what data each participant has
            var diagRows = uncategorized.map(function(u) {
                var p = u.p;
                if (!p || typeof p !== 'object') return '';
                var g = window._pGender(p) || '—';
                var _smDiag = window._pSkillMap(p);
                var skill = (_smDiag && tSportForDiag && _smDiag[tSportForDiag]) || window._pDefaultCat(p) || '—';
                var bd = window._pBirth(p) || '—';
                var uid = p.uid ? p.uid.substring(0, 6) + '…' : '(sem uid)';
                return '<tr style="font-size:0.72rem;border-bottom:1px solid var(--sp-b-255-255-255-006,rgba(255,255,255,0.06));">' +
                    '<td style="padding:3px 6px;color:var(--text-bright);">' + window._safeHtml(u.name || '?') + '</td>' +
                    '<td style="padding:3px 6px;color:' + window._spCor((g === '—' ? '#f87171' : '#86efac'), 'color') + ';">' + window._safeHtml(g) + '</td>' +
                    '<td style="padding:3px 6px;color:' + window._spCor((skill === '—' ? '#f87171' : '#86efac'), 'color') + ';">' + window._safeHtml(skill) + '</td>' +
                    '<td style="padding:3px 6px;color:' + window._spCor((bd === '—' ? '#fca5a5' : '#86efac'), 'color') + ';">' + (bd !== '—' ? '✓' : '—') + '</td>' +
                    '<td style="padding:3px 6px;color:var(--text-muted);">' + uid + '</td>' +
                    '</tr>';
            }).join('');
            var diagTable = diagRows ? (
                '<details id="cat-auto-diag" style="margin-top:10px;display:none;">' +
                '<summary style="font-size:0.72rem;color:var(--text-muted);cursor:pointer;padding:4px 0;">🔍 Dados de perfil detectados (por que não atribuiu)</summary>' +
                '<table style="width:100%;margin-top:6px;border-collapse:collapse;">' +
                '<thead><tr style="font-size:0.7rem;color:var(--text-muted);">' +
                '<th style="padding:3px 6px;text-align:left;">Nome</th>' +
                '<th style="padding:3px 6px;text-align:left;">Gênero</th>' +
                '<th style="padding:3px 6px;text-align:left;">Habilidade</th>' +
                '<th style="padding:3px 6px;text-align:left;">Nasc.</th>' +
                '<th style="padding:3px 6px;text-align:left;">UID</th>' +
                '</tr></thead><tbody>' + diagRows + '</tbody></table>' +
                '<p style="font-size:0.7rem;color:var(--sp-c-f87171,#f87171);margin-top:6px;">🔴 vermelho = dado ausente no objeto de inscrição. Se o perfil tiver o dado, ele será buscado ao abrir esse painel — aguarde o auto-assign.</p>' +
                '</details>'
            ) : '';
            uncatHtml = '<div class="cat-mgr-uncat-zone" style="margin-top:1rem;padding:1rem;background:rgba(239,68,68,0.06);border:1px dashed rgba(239,68,68,0.3);border-radius:12px;">' +
                '<div style="font-weight:700;color:var(--sp-c-fca5a5,#fca5a5);font-size:0.85rem;margin-bottom:8px;">' + _t('cat.noCategory', {count: uncategorized.length}) + '</div>' +
                '<div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:10px;">' + _t('cat.dragToAssign') + '</div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:8px;">' + uncatCards + '</div>' +
                diagTable +
                '</div>';
        }

        // v1.3.12-beta: cabeçalho padronizado via _renderBackHeader.
        // Voltar navega de volta pro detalhe do torneio.
        var hdr = (typeof window._renderBackHeader === 'function')
            ? window._renderBackHeader({
                href: '#tournaments/' + tId,
                label: 'Voltar',
                middleHtml: '<span style="font-size:0.88rem;font-weight:700;color:var(--text-bright);">🏷️ Categorias</span>'
            })
            : '';

        // Conteúdo da página renderizado direto no view-container (sem
        // modal-overlay wrapper). Mantém o id="cat-manager-modal" no nó
        // interno pra preservar selectors usados pelo drag/drop.
        var reqBanner = (typeof window._categoryRequestsBannerHtml === 'function')
            ? window._categoryRequestsBannerHtml(t) : '';
        var pageHtml = hdr +
            '<div id="' + modalId + '" style="max-width:760px;margin:0 auto;padding:1rem;">' +
            reqBanner +
            '<div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:1rem;">' + _t('cat.dragInstructions') + '</div>' +
            '<div id="cat-mgr-cards">' + catRowsHtml + '</div>' +
            uncatHtml +
            '</div>';

        _catMgrTid = tId;   // a delegação lê daqui qual torneio está aberto
        container.innerHTML = pageHtml;
        _attachCatManagerDragDrop(tId);
        if (typeof window._reflowChrome === 'function') window._reflowChrome();

        // (os cliques vivem na delegação única — ver _catMgrTid)
    };

    // ---- Detail view: participants in a specific category ----
    var _renderCategoryDetail = function(catName) {
        var t = window._findTournamentById(tId);
        if (!t) return;
        var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];

        // Filter participants in this category (supports multi-category) — track their index in parts[]
        var catParticipants = [];
        parts.forEach(function(p, idx) {
            if (typeof p !== 'object') return;
            if (window._participantInCategory(p, catName)) {
                catParticipants.push({ p: p, idx: idx });
            }
        });

        // Build participant cards with source badges and remove button
        var pCardsHtml = catParticipants.length > 0
            ? catParticipants.map(function(item) {
                var p = item.p;
                var pIdx = item.idx;
                var name = p.displayName || p.name || 'Sem nome';
                var email = p.email || '';
                var initial = name.charAt(0).toUpperCase();
                var origCat = p.originalCategory ? ' <span style="font-size:0.7rem;color:var(--text-muted);opacity:0.7;">(' + window._safeHtml(p.originalCategory) + ')</span>' : '';
                // Source badge
                var srcBadge = '';
                if (p.categorySource === 'perfil') {
                    srcBadge = '<span style="display:inline-block;padding:1px 6px;border-radius:6px;font-size:0.6rem;font-weight:600;background:rgba(34,197,94,0.12);color:var(--sp-c-4ade80,#4ade80);border:1px solid rgba(34,197,94,0.25);margin-left:4px;">(perfil)</span>';
                } else if (p.wasUncategorized) {
                    srcBadge = '<span style="display:inline-block;padding:1px 6px;border-radius:6px;font-size:0.6rem;font-weight:600;background:rgba(239,68,68,0.1);color:var(--sp-c-fca5a5,#fca5a5);border:1px solid rgba(239,68,68,0.2);margin-left:4px;">(sem cat.)</span>';
                }
                // Remove button
                var catNameEsc = catName.replace(/\\/g, '\\\\').replace(/"/g, '&quot;');
                var removeBtn = '<button class="cat-remove-participant-btn" data-pidx="' + pIdx + '" data-cat="' + catNameEsc + '" title="Remover da categoria" ' +
                    'style="flex-shrink:0;width:32px;height:32px;border-radius:50%;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.2);display:flex;align-items:center;justify-content:center;cursor:pointer;transition:all 0.2s;" ' +
                    'onmouseenter="this.style.background=\'rgba(239,68,68,0.3)\'" onmouseleave="this.style.background=\'rgba(239,68,68,0.1)\'">' +
                    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>' +
                    '</button>';
                return '<div style="display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:12px;background:rgba(99,102,241,0.06);border:1px solid rgba(99,102,241,0.15);">' +
                    '<div style="width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#6366f1,#818cf8);display:flex;align-items:center;justify-content:center;color:white;font-weight:700;font-size:0.9rem;flex-shrink:0;">' + initial + '</div>' +
                    '<div style="flex:1;min-width:0;">' +
                    '<div style="font-weight:600;font-size:0.9rem;color:var(--text-bright);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + window._safeHtml(name) + srcBadge + origCat + '</div>' +
                    (email ? '<div style="font-size:0.75rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + window._safeHtml(email) + '</div>' : '') +
                    '</div>' +
                    removeBtn +
                    '</div>';
            }).join('')
            : '<div style="text-align:center;padding:2rem 1rem;color:var(--text-muted);font-size:0.9rem;font-style:italic;">Nenhum inscrito nesta categoria.</div>';

        var catNameEscId = catName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        var detailModalId = 'cat-detail-modal-' + catNameEscId;
        var detailHtml = '<div id="' + detailModalId + '" style="display:flex;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);backdrop-filter:blur(6px);z-index:10001;align-items:flex-start;justify-content:center;overflow-y:auto;padding:2rem 1rem;" onclick="event.stopPropagation();">' +
            '<div style="background:var(--bg-card);width:95%;max-width:600px;border-radius:18px;border:1px solid var(--border-color);box-shadow:0 24px 48px rgba(0,0,0,0.5);margin:auto;animation:fadeIn 0.2s ease;">' +
            '<div style="padding:1.25rem 1.5rem;border-bottom:1px solid var(--border-color);display:flex;justify-content:space-between;align-items:center;">' +
            '<h3 style="margin:0;font-size:1.15rem;color:var(--text-bright);">🏷️ ' + window._displayCategoryName(catName) + '</h3>' +
            '<button style="background:none;border:none;color:var(--text-muted);font-size:1.5rem;cursor:pointer;line-height:1;" onclick="document.getElementById(\'' + detailModalId + '\').remove();">&times;</button>' +
            '</div>' +
            '<div style="padding:10px 1.5rem 0;">' +
            '<button class="btn btn-outline btn-sm hover-lift" style="display:inline-flex;align-items:center;gap:6px;padding:6px 16px;border-radius:20px;font-size:0.8rem;" onclick="window._catManagerRender();"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5M12 19l-7-7 7-7"/></svg> Voltar</button>' +
            '</div>' +
            '<div style="padding:0 1.5rem 1.5rem;">' +
            '<div style="font-size:0.85rem;color:var(--text-muted);margin-bottom:12px;">' + (function(){ var _ppl = window._peopleInList ? window._peopleInList(catParticipants) : catParticipants.length; return _ppl + ' inscrito' + (_ppl !== 1 ? 's' : ''); })() + '</div>' +
            '<div style="display:flex;flex-direction:column;gap:8px;">' + pCardsHtml + '</div>' +
            '</div>' +
            '</div></div>';

        var el = document.getElementById(detailModalId);
        if (el) el.remove();
        _catMgrTid = tId;
        document.body.insertAdjacentHTML('beforeend', detailHtml);

        // (os cliques vivem na delegação única — ver _catMgrTid)
    };

    // Normalização canônica: a tela nunca corrige nem grava o torneio. Ela só
    // pede à Function que releia o documento e aplique a limpeza transacional.
    window._requestTournamentCategoryNormalization(tId);

    _renderModal();

    // Save reference for re-render
    window._catManagerRender = _renderModal;
    window._catManagerTid = tId;

    // Auto-assign uncategorized participants based on their Firestore profiles.
    if (typeof window._autoAssignCategoriesAsync === 'function') {
        window._autoAssignCategoriesAsync(tId).then(function(n) {
            if (n > 0) {
                _renderModal();
                if (typeof showNotification === 'function') showNotification('✅ ' + n + ' participante(s) categorizados automaticamente', '', 'success');
            } else {
                // Show diagnostic in the uncategorized section
                var diagEl = document.getElementById('cat-auto-diag');
                if (diagEl) diagEl.style.display = '';
            }
        }).catch(function(err) {
            var diagEl = document.getElementById('cat-auto-diag');
            if (diagEl) { diagEl.style.display = ''; diagEl.innerHTML = '⚠️ Erro no auto-assign: ' + (err && err.message || err); }
        });
    }
};

// Central re-render: tries the inline section (tournament detail) first, then the full category page
window._refreshCatMgr = function(tId) {
    var inlineEl = document.getElementById('inline-cat-mgr-' + tId);
    if (inlineEl) {
        window._hydrateInlineCatMgr(tId);
    } else if (window._catManagerRender) {
        window._catManagerRender();
    }
};

// Build the HTML string for the inline category section (embeds inside tournament detail)
window._buildInlineCatMgrHTML = function(tId) {
    var t = window._findTournamentById(tId);
    if (!t) return '';
    var categories = window._sortCategoriesBySkillOrder(window._getTournamentCategories(t).slice(), t.skillCategories);
    // v2.8.55: torneio de CATEGORIA ÚNICA (ou sem categorias) não mostra a seção de
    // gerenciar categorias — não há "entre categorias" pra arrastar nem "sem categoria"
    // a distinguir (todo mundo pertence à única categoria, e o sorteio já encaixa).
    if (!categories || categories.length <= 1) return '';
    var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];

    var catCounts = {};
    var catPartsMap = {};
    categories.forEach(function(c) { catCounts[c] = 0; catPartsMap[c] = []; });
    var uncategorized = [];
    parts.forEach(function(p, idx) {
        var pName = typeof p === 'string' ? p : (p.displayName || p.name || '');
        var pCats = window._getParticipantCategories(p);
        var hasValidCat = false;
        pCats.forEach(function(pc) {
            if (categories.indexOf(pc) !== -1) {
                catCounts[pc] = (catCounts[pc] || 0) + 1;
                catPartsMap[pc].push({ name: pName, idx: idx, p: p });
                hasValidCat = true;
            }
        });
        if (!hasValidCat) uncategorized.push({ name: pName, idx: idx, p: p });
    });

    var genderPrefixes = ['Fem', 'Masc', 'Misto Aleat.', 'Misto Obrig.'];
    var catRows = [];
    var usedCats = {};
    genderPrefixes.forEach(function(prefix) {
        var rowCats = categories.filter(function(c) { return c.toLowerCase().startsWith(prefix.toLowerCase()); });
        if (rowCats.length > 0) { catRows.push({ prefix: prefix, cats: rowCats }); rowCats.forEach(function(c) { usedCats[c] = true; }); }
    });
    var otherCats = categories.filter(function(c) { return !usedCats[c]; });
    if (otherCats.length > 0) catRows.push({ prefix: '', cats: otherCats });

    var mergedCatSet = {};
    (t.mergeHistory || []).forEach(function(mh) { mergedCatSet[mh.mergedName] = true; });
    var _skillCats = t.skillCategories || [];
    var _gpList = ['Fem', 'Masc', 'Misto Aleat.', 'Misto Obrig.'];
    categories.forEach(function(cat) {
        if (mergedCatSet[cat]) return;
        if (cat.indexOf('/') !== -1) { mergedCatSet[cat] = true; return; }
        if (_skillCats.length > 0 && _gpList.some(function(gp) { return cat === gp; })) mergedCatSet[cat] = true;
    });

    var catRowsHtml = catRows.map(function(row) {
        return '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:10px;">' +
            row.cats.map(function(cat) {
                var count = catCounts[cat] || 0;
                var catEsc = cat.replace(/\\/g, '\\\\').replace(/"/g, '&quot;').replace(/'/g, "\\'");
                var catDisplay = window._displayCategoryName(cat);
                var isMerged = !!mergedCatSet[cat];
                var unmergeIcon = isMerged && !_isCanonicalCategoryRoster(t)
                    ? '<div class="cat-unmerge-btn" data-unmerge-cat="' + catEsc + '" title="Desmesclar" style="position:absolute;top:3px;right:3px;width:20px;height:20px;border-radius:50%;background:rgba(239,68,68,0.15);display:flex;align-items:center;justify-content:center;cursor:pointer;transition:all 0.2s;z-index:2;" onmouseenter="this.style.background=\'rgba(239,68,68,0.35)\'" onmouseleave="this.style.background=\'rgba(239,68,68,0.15)\'"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2.5" stroke-linecap="round"><path d="M16 3h5v5M8 3H3v5M16 21h5v-5M8 21H3v-5"/></svg></div>'
                    : '';
                var delRight = isMerged ? '27px' : '3px';
                var deleteBtn = count === 0
                    ? '<div class="cat-delete-btn" data-cat="' + catEsc + '" title="Excluir categoria" style="position:absolute;top:3px;right:' + delRight + ';width:20px;height:20px;border-radius:50%;background:rgba(239,68,68,0.15);display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:1rem;line-height:1;color:var(--sp-c-f87171,#f87171);font-weight:700;z-index:2;" onmouseenter="this.style.background=\'rgba(239,68,68,0.35)\'" onmouseleave="this.style.background=\'rgba(239,68,68,0.15)\'">×</div>'
                    : '';
                var catParts = catPartsMap[cat] || [];
                var chipsHtml = catParts.map(function(item) {
                    var pNameSafe = typeof window._safeHtml === 'function' ? window._safeHtml(item.name) : item.name;
                    return '<div class="cat-mgr-participant-in-cat" draggable="true" data-pidx="' + item.idx + '" data-sourcecat="' + catEsc + '" style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border-radius:6px;background:rgba(99,102,241,0.15);border:1px solid rgba(99,102,241,0.3);cursor:grab;font-size:0.78rem;font-weight:500;color:var(--text-bright);touch-action:none;white-space:nowrap;"><span style="font-size:0.65rem;opacity:0.7;">👤</span>' + pNameSafe + '</div>';
                }).join('');
                var emptyLabel = count === 0 ? '<div style="font-size:0.72rem;color:var(--text-muted);font-style:italic;padding:2px 0;">nenhum inscrito</div>' : '';
                var prRight = (isMerged || count === 0) ? '44px' : '8px';
                return '<div class="cat-mgr-card" draggable="' + (!_isCanonicalCategoryRoster(t)) + '" data-cat="' + catEsc + '" style="position:relative;display:inline-flex;flex-direction:column;align-items:flex-start;padding:10px 14px;border-radius:12px;background:rgba(99,102,241,0.08);border:2px solid rgba(99,102,241,0.2);cursor:default;transition:border-color 0.2s;min-width:120px;">' +
                    unmergeIcon + deleteBtn +
                    '<div style="font-weight:700;font-size:0.8rem;color:var(--sp-c-818cf8,#818cf8);white-space:nowrap;margin-bottom:6px;padding-right:' + prRight + ';">' + catDisplay + '</div>' +
                    '<div style="display:flex;flex-wrap:wrap;gap:4px;">' + chipsHtml + '</div>' +
                    emptyLabel + '</div>';
            }).join('') + '</div>';
    }).join('');

    var uncatHtml = '';
    if (uncategorized.length > 0) {
        var uncatCards = uncategorized.map(function(u) {
            return '<div class="cat-mgr-participant" draggable="true" data-pidx="' + u.idx + '" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:8px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);cursor:grab;font-size:0.85rem;font-weight:500;color:var(--sp-c-fca5a5,#fca5a5);touch-action:none;"><span style="font-size:0.7rem;">👤</span> ' + window._safeHtml(u.name || 'Sem nome') + '</div>';
        }).join('');
        uncatHtml = '<div class="cat-mgr-uncat-zone" style="margin-top:0.75rem;padding:0.75rem 1rem;background:rgba(239,68,68,0.06);border:1px dashed rgba(239,68,68,0.3);border-radius:12px;">' +
            '<div style="font-weight:700;color:var(--sp-c-fca5a5,#fca5a5);font-size:0.82rem;margin-bottom:6px;">' + uncategorized.length + ' sem categoria — arraste para uma categoria</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;">' + uncatCards + '</div></div>';
    }

    return '<div style="margin-top:1.25rem;border-top:1px solid var(--border-color);padding-top:1rem;">' +
        '<div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:0.75rem;">🏷️ Arraste participantes entre categorias para reorganizá-los</div>' +
        catRowsHtml + uncatHtml + '</div>';
};

// Inject the inline category section into its placeholder and attach events
window._hydrateInlineCatMgr = function(tId) {
    var container = document.getElementById('inline-cat-mgr-' + tId);
    if (!container) return;

    // O saneamento de categorias únicas e rótulos antigos é sempre servidor-side.
    // A hidratação só pede a normalização idempotente; não muda estado local.
    window._requestTournamentCategoryNormalization(tId);

    // Preserve scroll: replacing innerHTML removes the focused button from the DOM,
    // causing the browser to move focus to body and scroll to top.
    // After drag-drop the browser may reset scroll before this runs (100ms delay),
    // so we use the value captured synchronously at drop time when available.
    var _savedScrollY = (_catMgrDropScrollY !== null ? _catMgrDropScrollY : 0) || window.scrollY || window.pageYOffset || 0;
    _catMgrDropScrollY = null;
    _catMgrTid = tId;   // a delegação lê daqui qual torneio está aberto
    container.innerHTML = window._buildInlineCatMgrHTML(tId);
    if (_savedScrollY > 0) window.scrollTo({ top: _savedScrollY, behavior: 'instant' });
    _attachCatManagerDragDrop(tId);

    // (os cliques vivem na delegação única — ver _catMgrTid)
};


/* ══ OS CLIQUES DO GERENCIADOR DE CATEGORIAS, POR DELEGAÇÃO (2.0.96) ═══════════
 *
 * Eram CINCO pontos ligando `addEventListener` botão a botão — e os mesmos três botões
 * apareciam em DOIS lugares (o gerenciador de página e o embutido), cada um com sua
 * cópia da ligação. Funcionava porque, a cada `container.innerHTML = …`, alguém lembrava
 * de religar na linha seguinte.
 *
 * ⛔ DEPENDER DE LEMBRAR É O BUG. Foi exatamente isso que travou o jogo 63 do Confra
 * (25/ago): a dashboard ligava clique no render, a seção passou a ser montada depois, e
 * o botão de aprovar nasceu morto — aparecia e o clique não fazia NADA, sem erro, sem
 * aviso, sem Sentry. Aqui ninguém quebrou ainda; a diferença é que agora não dá mais.
 *
 * Com delegação no `document`, botão que exista agora ou venha a existir funciona — e as
 * duas pontas passam a ser UMA ([[feedback_unify_dual_entry_points]]).
 */
(function () {
  // ⛔ o guarda é pela FUNÇÃO, não pela existência do objeto: os testes headless montam um
  // `document` de mentira com só o que usam (getElementById, querySelector…), e checar
  // `typeof document === 'undefined'` passava direto e quebrava a carga do arquivo inteiro.
  if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
  if (document.__spCatMgrDelegado) return;
  document.__spCatMgrDelegado = true;
  document.addEventListener('click', function (e) {
    var alvo = e && e.target;
    if (!alvo || !alvo.closest) return;
    var tId = _catMgrTid;
    if (!tId) return;
    var btn;
    if ((btn = alvo.closest('.cat-unmerge-btn'))) {
      e.stopPropagation();
      _unmergeCategoryAction(tId, btn.getAttribute('data-unmerge-cat'));
    } else if ((btn = alvo.closest('.cat-delete-btn'))) {
      e.stopPropagation();
      if (typeof window._deleteEmptyCategory === 'function') {
        window._deleteEmptyCategory(tId, btn.getAttribute('data-cat'));
      }
    } else if ((btn = alvo.closest('.cat-remove-participant-btn'))) {
      e.stopPropagation();
      _removeParticipantFromCategory(tId, parseInt(btn.getAttribute('data-pidx'), 10),
                                     btn.getAttribute('data-cat'));
    }
  });
})();

// Scroll position captured synchronously at drop time so _hydrateInlineCatMgr
// can restore it even if the browser resets scroll during the 100ms async gap.
var _catMgrDropScrollY = null;

// Attach drag-and-drop events for category manager (desktop + mobile touch)
function _attachCatManagerDragDrop(tId) {
    var _dragData = null; // Shared drag state for both desktop and touch
    var _catTournament = window._findTournamentById(tId);
    var _canonicalCategories = _isCanonicalCategoryRoster(_catTournament);

    // Category card drag (for merging)
    var catCards = document.querySelectorAll('.cat-mgr-card');
    catCards.forEach(function(card) {
        card.addEventListener('dragstart', function(e) {
            if (_canonicalCategories) { e.preventDefault(); return; }
            card._wasDragged = true;
            _dragData = { type: 'cat', cat: card.getAttribute('data-cat') };
            e.dataTransfer.setData('text/plain', 'cat');
            e.dataTransfer.effectAllowed = 'move';
            card.style.opacity = '0.5';
        });
        card.addEventListener('dragend', function() {
            card.style.opacity = '1';
            _dragData = null;
            catCards.forEach(function(c) { c.style.border = '2px solid rgba(99,102,241,0.2)'; });
        });
        card.addEventListener('dragover', function(e) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            card.style.border = '2px solid #fbbf24';
        });
        card.addEventListener('dragleave', function() {
            card.style.border = '2px solid rgba(99,102,241,0.2)';
        });
        card.addEventListener('drop', function(e) {
            e.preventDefault();
            e.stopPropagation();
            _catMgrDropScrollY = window.scrollY || window.pageYOffset || 0;
            card.style.border = '2px solid rgba(99,102,241,0.2)';
            var targetCat = card.getAttribute('data-cat');

            if (!_canonicalCategories && _dragData && _dragData.type === 'cat' && _dragData.cat !== targetCat) {
                _confirmMergeCategories(tId, _dragData.cat, targetCat);
            } else if (_dragData && _dragData.type === 'participant') {
                if (_dragData.sourceCat) {
                    // Moving from one category to another
                    if (_dragData.sourceCat !== targetCat) {
                        window._moveBetweenCategories(tId, _dragData.pidx, _dragData.sourceCat, targetCat);
                    }
                } else {
                    // Assigning from "sem cat." bucket
                    _assignParticipantCategory(tId, _dragData.pidx, targetCat);
                }
            }
            _dragData = null;
        });
    });

    // Participant drag from "sem cat." bucket (for assigning to category)
    var pCards = document.querySelectorAll('.cat-mgr-participant');
    pCards.forEach(function(pc) {
        pc.addEventListener('dragstart', function(e) {
            _dragData = { type: 'participant', pidx: parseInt(pc.getAttribute('data-pidx')), sourceCat: null };
            e.dataTransfer.setData('text/plain', 'participant');
            e.dataTransfer.effectAllowed = 'move';
            pc.style.opacity = '0.5';
        });
        pc.addEventListener('dragend', function() {
            pc.style.opacity = '1';
            _dragData = null;
        });
    });

    // Participant-in-category drag (for moving between categories or back to uncat)
    var pInCatCards = document.querySelectorAll('.cat-mgr-participant-in-cat');
    pInCatCards.forEach(function(pc) {
        pc.addEventListener('dragstart', function(e) {
            e.stopPropagation(); // prevent category card's dragstart from firing
            _dragData = {
                type: 'participant',
                pidx: parseInt(pc.getAttribute('data-pidx')),
                sourceCat: pc.getAttribute('data-sourcecat')
            };
            e.dataTransfer.setData('text/plain', 'participant');
            e.dataTransfer.effectAllowed = 'move';
            pc.style.opacity = '0.5';
        });
        pc.addEventListener('dragend', function() {
            pc.style.opacity = '1';
            _dragData = null;
        });
    });

    // Drop zone: "sem cat." bucket — drag participant from a category here to remove them
    var uncatZone = document.querySelector('.cat-mgr-uncat-zone');
    if (uncatZone) {
        uncatZone.addEventListener('dragover', function(e) {
            if (_dragData && _dragData.type === 'participant' && _dragData.sourceCat) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                uncatZone.style.border = '1px dashed rgba(239,68,68,0.7)';
                uncatZone.style.background = 'rgba(239,68,68,0.1)';
            }
        });
        uncatZone.addEventListener('dragleave', function() {
            uncatZone.style.border = '1px dashed rgba(239,68,68,0.3)';
            uncatZone.style.background = 'rgba(239,68,68,0.06)';
        });
        uncatZone.addEventListener('drop', function(e) {
            e.preventDefault();
            _catMgrDropScrollY = window.scrollY || window.pageYOffset || 0;
            uncatZone.style.border = '1px dashed rgba(239,68,68,0.3)';
            uncatZone.style.background = 'rgba(239,68,68,0.06)';
            if (_dragData && _dragData.type === 'participant' && _dragData.sourceCat) {
                _executeRemoveFromCategory(tId, _dragData.pidx, _dragData.sourceCat);
            }
            _dragData = null;
        });
    }

    // Touch drag-and-drop support for mobile
    var _touchDragEl = null;
    var _touchClone = null;
    // v2.4.71: long-press gate — uma ROLAGEM de tela não pode mais virar um
    // arraste de categoria (mesclagem acidental, incidente Confra 13/jun). O
    // arraste por toque só inicia após um toque longo deliberado (450ms) sem
    // mover o dedo. Mover antes disso = intenção de rolar → cancela o arme.
    var _lpTimer = null;        // timer do long-press
    var _lpArmed = false;       // long-press concluído → arraste ativo
    var _lpPending = null;      // alvo aguardando long-press
    var _lpStartX = 0, _lpStartY = 0;
    var _LP_MS = 450;           // duração do toque longo
    var _LP_MOVE_TOL = 12;      // px de tolerância antes de tratar como rolagem

    function _getTouchTarget(x, y) {
        if (_touchClone) _touchClone.style.display = 'none';
        var el = document.elementFromPoint(x, y);
        if (_touchClone) _touchClone.style.display = '';
        // Walk up to find .cat-mgr-card
        while (el && !el.classList.contains('cat-mgr-card')) {
            el = el.parentElement;
        }
        return el;
    }

    // Inicia o arraste de fato (chamado só após o long-press concluir).
    function _beginTouchDrag(target) {
        if (_canonicalCategories && target.classList.contains('cat-mgr-card')) return;
        _lpArmed = true;
        _touchDragEl = target;
        if (target.classList.contains('cat-mgr-participant-in-cat')) {
            _dragData = {
                type: 'participant',
                pidx: parseInt(target.getAttribute('data-pidx')),
                sourceCat: target.getAttribute('data-sourcecat')
            };
        } else if (target.classList.contains('cat-mgr-participant')) {
            _dragData = { type: 'participant', pidx: parseInt(target.getAttribute('data-pidx')), sourceCat: null };
        } else {
            _dragData = { type: 'cat', cat: target.getAttribute('data-cat') };
        }
        // Create visual clone
        var rect = target.getBoundingClientRect();
        _touchClone = target.cloneNode(true);
        _touchClone.id = 'cat-mgr-touch-clone'; // v2.8.26: id pra varredura de órfão na navegação
        _touchClone.setAttribute('data-drag-ghost', '1'); // v1.5.20: varredura global (store.js)
        _touchClone.removeAttribute('data-pidx'); // evita colidir com seletores do manager
        _touchClone.style.position = 'fixed';
        _touchClone.style.left = rect.left + 'px';
        _touchClone.style.top = rect.top + 'px';
        _touchClone.style.width = rect.width + 'px';
        _touchClone.style.opacity = '0.8';
        _touchClone.style.zIndex = '99999';
        _touchClone.style.pointerEvents = 'none';
        _touchClone.style.boxShadow = '0 8px 32px rgba(251,191,36,0.35)';
        _touchClone.style.border = '2px solid #fbbf24';
        _touchClone.style.borderRadius = '12px';
        document.body.appendChild(_touchClone);
        target.style.opacity = '0.3';
        target.setAttribute('data-drag-dimmed', '1'); // v1.5.20: varredura global
        // v1.5.20: publica a limpeza — a rede global (touchcancel/pointercancel/app pro
        // fundo/navegação) derruba o arraste mesmo que o evento não volte pra cá.
        window._activeDragReset = _onTouchCancel;
        if (window._haptic) window._haptic('medium');
    }

    function _onTouchStart(e) {
        var target = e.target.closest('.cat-mgr-participant-in-cat, .cat-mgr-participant, .cat-mgr-card');
        if (!target) return;
        // Não inicia arraste imediatamente: arma um long-press. Rolar (mover o
        // dedo) antes do tempo cancela — nunca vira arraste nem mesclagem.
        _lpArmed = false;
        _lpPending = target;
        var tch = (e.touches && e.touches[0]) || e;
        _lpStartX = tch.clientX; _lpStartY = tch.clientY;
        if (_lpTimer) clearTimeout(_lpTimer);
        _lpTimer = setTimeout(function() {
            _lpTimer = null;
            if (_lpPending) _beginTouchDrag(_lpPending);
        }, _LP_MS);
    }

    function _onTouchMove(e) {
        // Antes do long-press concluir: se o dedo se mover além da tolerância, é
        // rolagem → cancela o arme e deixa a tela rolar normalmente.
        if (!_lpArmed) {
            if (_lpTimer) {
                var tm = (e.touches && e.touches[0]) || e;
                if (Math.abs(tm.clientX - _lpStartX) > _LP_MOVE_TOL ||
                    Math.abs(tm.clientY - _lpStartY) > _LP_MOVE_TOL) {
                    clearTimeout(_lpTimer); _lpTimer = null; _lpPending = null;
                }
            }
            return; // permite rolagem nativa
        }
        if (!_touchClone) return;
        e.preventDefault();
        var touch = e.touches[0];
        _touchClone.style.left = (touch.clientX - _touchClone.offsetWidth / 2) + 'px';
        _touchClone.style.top = (touch.clientY - _touchClone.offsetHeight / 2) + 'px';
        // Highlight drop target
        var targetEl = _getTouchTarget(touch.clientX, touch.clientY);
        catCards.forEach(function(c) { c.style.border = '2px solid rgba(99,102,241,0.2)'; });
        if (targetEl && targetEl !== _touchDragEl) {
            targetEl.style.border = '2px solid #fbbf24';
        }
        if (typeof window._dragAutoScrollOnTouchMove === 'function') window._dragAutoScrollOnTouchMove(e);
    }

    function _onTouchEnd(e) {
        if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
        _lpPending = null;
        // Sem long-press concluído = foi toque/rolagem, não arraste → nada a fazer.
        if (!_lpArmed || !_touchClone) {
            if (_touchClone && _touchClone.parentElement) _touchClone.remove();
            if (_touchDragEl) { _touchDragEl.style.opacity = '1'; _touchDragEl.removeAttribute('data-drag-dimmed'); }
            _touchClone = null; _touchDragEl = null; _dragData = null; _lpArmed = false;
            if (window._activeDragReset === _onTouchCancel) window._activeDragReset = null;
            return;
        }
        _lpArmed = false;
        if (window._activeDragReset === _onTouchCancel) window._activeDragReset = null;
        _catMgrDropScrollY = window.scrollY || window.pageYOffset || 0;
        var touch = e.changedTouches[0];
        var targetEl = _getTouchTarget(touch.clientX, touch.clientY);
        if (_touchClone.parentElement) _touchClone.remove();
        if (_touchDragEl) { _touchDragEl.style.opacity = '1'; _touchDragEl.removeAttribute('data-drag-dimmed'); }
        catCards.forEach(function(c) { c.style.border = '2px solid rgba(99,102,241,0.2)'; });

        if (targetEl && _dragData) {
            var targetCat = targetEl.getAttribute('data-cat');
            if (!_canonicalCategories && _dragData.type === 'cat' && _dragData.cat !== targetCat) {
                _confirmMergeCategories(tId, _dragData.cat, targetCat);
            } else if (_dragData.type === 'participant') {
                if (_dragData.sourceCat) {
                    if (_dragData.sourceCat !== targetCat) {
                        window._moveBetweenCategories(tId, _dragData.pidx, _dragData.sourceCat, targetCat);
                    }
                } else {
                    _assignParticipantCategory(tId, _dragData.pidx, targetCat);
                }
            }
        } else if (_dragData && _dragData.type === 'participant' && _dragData.sourceCat) {
            // Dropped outside category card — check if it landed on the uncat zone
            var touch = e.changedTouches[0];
            var uncatZoneEl = document.querySelector('.cat-mgr-uncat-zone');
            if (uncatZoneEl) {
                var zr = uncatZoneEl.getBoundingClientRect();
                if (touch.clientX >= zr.left && touch.clientX <= zr.right &&
                    touch.clientY >= zr.top && touch.clientY <= zr.bottom) {
                    _executeRemoveFromCategory(tId, _dragData.pidx, _dragData.sourceCat);
                }
            }
        }

        _touchDragEl = null;
        _touchClone = null;
        _dragData = null;
        if (typeof window._dragAutoScrollStop === 'function') window._dragAutoScrollStop();
    }

    // v2.8.26: toque INTERROMPIDO (re-render mid-drag, cancelamento do SO) dispara
    // touchcancel, NÃO touchend → sem isto o clone ficava órfão no <body> (fantasma que
    // sobrevivia até à dashboard). Limpa igual ao caminho "não-arraste" do touchend.
    function _onTouchCancel() {
        if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
        _lpPending = null;
        var orphan = document.getElementById('cat-mgr-touch-clone');
        if (orphan && orphan.parentElement) orphan.remove();
        if (_touchClone && _touchClone.parentElement) _touchClone.remove();
        if (_touchDragEl) { _touchDragEl.style.opacity = '1'; _touchDragEl.removeAttribute('data-drag-dimmed'); }
        _touchClone = null; _touchDragEl = null; _dragData = null; _lpArmed = false;
        if (window._activeDragReset === _onTouchCancel) window._activeDragReset = null;
        if (typeof window._dragAutoScrollStop === 'function') window._dragAutoScrollStop();
    }

    // Bind touch events: works for the modal overlay AND for the inline manager
    // (inline manager uses a different container ID, so bind to whichever exists)
    var touchRoot = document.getElementById('cat-manager-modal') ||
                    document.getElementById('inline-cat-mgr-' + tId);
    if (touchRoot) {
        touchRoot.addEventListener('touchstart', _onTouchStart, { passive: true });
        touchRoot.addEventListener('touchmove', _onTouchMove, { passive: false });
        touchRoot.addEventListener('touchend', _onTouchEnd, { passive: true });
        touchRoot.addEventListener('touchcancel', _onTouchCancel, { passive: true });
    }
    // v2.8.26: rede de segurança GLOBAL — qualquer clone de toque órfão é varrido em
    // toda troca de hash (navegação). Registrado uma única vez.
    if (!window._catCloneSweepBound) {
        window._catCloneSweepBound = true;
        window.addEventListener('hashchange', function () {
            var orphan = document.getElementById('cat-mgr-touch-clone');
            if (orphan && orphan.parentElement) orphan.remove();
        });
    }
}

// Sort skill suffixes by strength (alphabetical = strongest first: A > B > C > D ...)
function _sortSkillParts(parts) {
    return parts.slice().sort(function(a, b) {
        // Compare alphabetically — A < B < C means A is stronger
        return a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
    });
}

// Confirm and execute category merge
function _confirmMergeCategories(tId, sourceCat, targetCat) {
    var t = window._findTournamentById(tId);
    var skillCats = (t && t.skillCategories) ? t.skillCategories : [];

    // Build merged name with skill suffixes sorted by strength (A before B before C...)
    // "Fem C" + "Fem A" → "Fem A/C" (not "Fem C/A")
    // "Fem B/C" + "Fem D" → "Fem B/C/D"
    // If ALL skill categories are merged → simplify to just the prefix ("Masc A/B/C/D" → "Masc")
    // Gender prefixes can be multi-word: "Misto Aleat.", "Misto Obrig."
    var _gPrefixes = ['Misto Aleat.', 'Misto Obrig.', 'Fem', 'Masc'];
    function _extractGenderPrefix(cat) {
        for (var i = 0; i < _gPrefixes.length; i++) {
            if (cat.startsWith(_gPrefixes[i])) {
                var suffix = cat.substring(_gPrefixes[i].length).trim();
                return { prefix: _gPrefixes[i], suffix: suffix };
            }
        }
        // Fallback: first word
        var sp = cat.indexOf(' ');
        if (sp !== -1) return { prefix: cat.substring(0, sp), suffix: cat.substring(sp + 1) };
        return { prefix: cat, suffix: '' };
    }
    var sInfo = _extractGenderPrefix(sourceCat);
    var tInfo = _extractGenderPrefix(targetCat);
    var mergedName = '';
    if (sInfo.prefix === tInfo.prefix) {
        // Common prefix — collect all skill suffixes, deduplicate and sort by strength
        var prefix = sInfo.prefix;
        var sSuffixes = sInfo.suffix.split('/').map(function(s) { return s.trim(); }).filter(function(s) { return s; });
        var tSuffixes = tInfo.suffix.split('/').map(function(s) { return s.trim(); }).filter(function(s) { return s; });
        var allSuffixes = {};
        sSuffixes.concat(tSuffixes).forEach(function(s) { if (s) allSuffixes[s] = true; });
        var sorted = _sortSkillParts(Object.keys(allSuffixes));

        // Check if all skill categories are now merged — simplify to just prefix
        if (skillCats.length > 0 && sorted.length >= skillCats.length) {
            var allPresent = skillCats.every(function(sc) { return allSuffixes[sc.trim()]; });
            if (allPresent) {
                mergedName = prefix;
            } else {
                mergedName = prefix + ' ' + sorted.join('/');
            }
        } else {
            mergedName = prefix + ' ' + sorted.join('/');
        }
    } else {
        // No common prefix — sort the two full names
        var both = [sourceCat, targetCat].sort(function(a, b) {
            return a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
        });
        mergedName = both.join('/');
    }

    var _dn = window._displayCategoryName || function(c) { return c; };
    // v2.4.71: confirmação SEMPRE explícita antes de mesclar. Se por algum motivo
    // o diálogo rico não estiver disponível (cache antigo, erro de carga), cai no
    // confirm() nativo — uma mesclagem NUNCA pode ocorrer sem um "sim" do usuário.
    if (typeof showAlertDialog === 'function') {
        showAlertDialog(
            _t('cat.mergeDialogTitle'),
            _t('cat.mergeDialogMsg', {src: _dn(sourceCat), target: _dn(targetCat), merged: _dn(mergedName)}),
            function() {
                _executeMerge(tId, sourceCat, targetCat, mergedName);
            },
            { type: 'warning', confirmText: _t('btn.merge'), cancelText: _t('btn.cancel'), showCancel: true }
        );
    } else {
        var _ok = window.confirm('Mesclar ' + _dn(sourceCat) + ' com ' + _dn(targetCat) + ' → ' + _dn(mergedName) + '?\n\nTodos os participantes das duas categorias irão para a categoria mesclada. Você pode desfazer depois no botão ⤺ do card.');
        if (_ok) _executeMerge(tId, sourceCat, targetCat, mergedName);
    }
}

// Reapplies one merge intent to whichever tournament snapshot it receives.
// The caller uses it once for the live UI and again inside commitTournamentTx.
function _applyCategoryMerge(t, sourceCat, targetCat, mergedName, timestamp) {
    if (!t) return false;
    var _mergeCats = t.combinedCategories || [];
    if (_mergeCats.indexOf(sourceCat) === -1 && _mergeCats.indexOf(targetCat) === -1) return false;

    var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];

    // FIRST: Record pre-merge mapping BEFORE moving participants
    // This is critical for unmerge — we need to know who was in sourceCat vs targetCat
    var premergeMap = {};
    parts.forEach(function(p) {
        if (typeof p !== 'object') return;
        // Chave da entrada canônica: inclui TODOS os membros da dupla e separa
        // UID, manualParticipantId e rótulo legado. E-mail jamais identifica
        // participante; nome só sobrevive como compatibilidade de doc sem ID.
        // Casa com a mesma fórmula no read de _executeUnmerge.
        var pKey = window._participantEntryKey ? window._participantEntryKey(p) : '';
        if (!pKey) return;
        if (window._participantInCategory(p, sourceCat)) {
            premergeMap[pKey] = sourceCat;
        } else if (window._participantInCategory(p, targetCat)) {
            premergeMap[pKey] = targetCat;
        }
    });

    // THEN: Update all participants in source or target category to new merged category
    parts.forEach(function(p) {
        if (typeof p !== 'object') return;
        var pCats = window._getParticipantCategories(p);
        var changed = false;
        var newCats = pCats.map(function(c) {
            if (c === sourceCat || c === targetCat) {
                if (!p.originalCategory) p.originalCategory = c;
                changed = true;
                return mergedName;
            }
            return c;
        });
        // Deduplicate (both source and target might be present)
        var unique = [];
        newCats.forEach(function(c) { if (unique.indexOf(c) === -1) unique.push(c); });
        if (changed) {
            window._setParticipantCategories(p, unique);
        }
    });

    // Update combinedCategories: remove source and target, add merged
    var cats = t.combinedCategories || [];
    var newCats = cats.filter(function(c) { return c !== sourceCat && c !== targetCat; });
    newCats.push(mergedName);
    t.combinedCategories = newCats;

    // Also update category references on every match — use canonical
    // collector so refs in t.groups/t.thirdPlaceMatch/t.rodadas also move.
    if (typeof window._collectAllMatches === 'function') {
        window._collectAllMatches(t).forEach(function(m) {
            if (m && (m.category === sourceCat || m.category === targetCat)) {
                m.category = mergedName;
            }
        });
    } else {
        // Defensive fallback: bracket-model.js not loaded.
        (t.rounds || []).forEach(function(r) {
            (r.matches || []).forEach(function(m) {
                if (m.category === sourceCat || m.category === targetCat) {
                    m.category = mergedName;
                }
            });
        });
    }

    // Also update standings category references
    (t.standings || []).forEach(function(s) {
        if (s.category === sourceCat || s.category === targetCat) {
            s.category = mergedName;
        }
    });

    // Save merge history for undo support — uses premergeMap captured BEFORE moving
    if (!t.mergeHistory) t.mergeHistory = [];
    var mergeRecord = {
        mergedName: mergedName,
        sourceCat: sourceCat,
        targetCat: targetCat,
        timestamp: timestamp || Date.now(),
        participants: premergeMap // chave tipada da entrada → categoria antes da mesclagem
    };
    t.mergeHistory.push(mergeRecord);

    return true;
}

// Execute the actual merge
function _executeMerge(tId, sourceCat, targetCat, mergedName) {
    var t = window._findTournamentById(tId);
    if (!t) return;
    var timestamp = Date.now();
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    window.FirestoreDB._callFn('mergeTournamentCategories', { tournamentId: tId, sourceCat: sourceCat, targetCat: targetCat, mergedName: mergedName, timestamp: timestamp })
        .then(function() {
            if (typeof showNotification === 'function') showNotification(_t('cat.merged'), _t('cat.mergedMsg', { src: sourceCat, target: targetCat, merged: mergedName }) + ' — toque no ⤺ do card para desfazer.', 'success');
            setTimeout(function() { window._refreshCatMgr(tId); }, 100);
        }).catch(function(e) { if (typeof showNotification === 'function') showNotification('Erro', (e && e.message) || 'Não foi possível mesclar as categorias.', 'error'); });
}

// Remove a participant from a specific category (set as uncategorized)
function _removeParticipantFromCategory(tId, pIdx, category) {
    var t = window._findTournamentById(tId);
    if (!t || !t.participants) return;

    var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants);
    if (pIdx < 0 || pIdx >= parts.length) return;

    var p = parts[pIdx];
    if (typeof p !== 'object') return;
    var pName = p.displayName || p.name || 'Sem nome';

    showAlertDialog(
        _t('cat.removeFromCatTitle'),
        _t('cat.removeFromCatMsg', {name: pName, cat: window._displayCategoryName(category)}),
        function() {
            _executeRemoveFromCategory(tId, pIdx, category);
        },
        { type: 'warning', confirmText: _t('btn.remove'), cancelText: _t('btn.cancel'), showCancel: true }
    );
}

function _executeRemoveFromCategory(tId, pIdx, category) {
    var t = window._findTournamentById(tId);
    if (!t || !t.participants) return;

    var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants);
    if (pIdx < 0 || pIdx >= parts.length) return;

    var p = parts[pIdx];
    if (typeof p !== 'object') return;
    var pName = p.displayName || p.name || 'Sem nome';

    // L7: a tela só descreve a identidade e a categoria desejada. A Function
    // relê o elenco fresco e grava a mudança; não há escrita otimista local.
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    if (_isCanonicalCategoryRoster(t)) {
        // "Remover da categoria" no modelo antigo significava deixar uma vaga
        // sem categoria. Isso não existe no registro canônico: a inscrição é
        // sempre uma identidade + categoryId. Não simulamos o estado inválido
        // com a Function legada; a organização deve mover para outra categoria
        // tipada ou retirar a inscrição pelo fluxo próprio.
        if (typeof showNotification === 'function') showNotification('⚠️ Categoria canônica', 'Mova a inscrição para outra categoria ou retire-a do torneio; uma inscrição canônica não fica sem categoria.', 'error');
        return;
    }
    var identity = _assignmentParticipantIdentity(p);
    if (!identity) return;
    window.FirestoreDB._callFn('applyEnrollmentAssignments', {
        tournamentId: tId,
        sport: t.sport || '',
        edits: [Object.assign(identity, { category: '', uncategorizedByOrganizer: true })]
    }).then(function() {
        if (typeof showNotification === 'function') showNotification(_t('cat.participantRemoved'), _t('cat.removedMsg', { name: pName, cat: window._displayCategoryName(category) }), 'success');
        setTimeout(function() { window._refreshCatMgr(tId); }, 100);
    }).catch(function(err) {
        if (typeof showNotification === 'function') showNotification('⚠️ Não foi possível atualizar a categoria', (err && err.message) || 'Tente novamente.', 'error');
    });
}

// Move a participant from one category to another (organizer drag-and-drop)
window._moveBetweenCategories = function(tId, pIdx, sourceCat, targetCat) {
    var t = window._findTournamentById(tId);
    if (!t || !t.participants) return;
    var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants);
    if (pIdx < 0 || pIdx >= parts.length) return;
    var p = parts[pIdx];
    if (typeof p !== 'object') return;
    var pName = p.displayName || p.name || 'Sem nome';

    // L7: quem encontra a inscrição e substitui a categoria é a Function.
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    if (_isCanonicalCategoryRoster(t)) {
        _reclassifyCanonicalCategory(t, tId, p, targetCat, sourceCat).then(function(result) {
            if (typeof showNotification === 'function') {
                var suffix = result && result.movedPair ? ' A dupla fixa foi movida junto.' : '';
                showNotification('✅ Categoria atualizada', pName + ': ' + window._displayCategoryName(sourceCat) + ' → ' + window._displayCategoryName(targetCat) + suffix, 'success');
            }
            setTimeout(function() { window._refreshCatMgr(tId); }, 100);
        }).catch(function(err) {
            if (typeof showNotification === 'function') showNotification('⚠️ Não foi possível atualizar a categoria', (err && err.message) || 'Tente novamente.', 'error');
        });
        return;
    }
    var identity = _assignmentParticipantIdentity(p);
    if (!identity) return;
    window.FirestoreDB._callFn('applyEnrollmentAssignments', {
        tournamentId: tId,
        sport: t.sport || '',
        edits: [Object.assign(identity, { category: targetCat })]
    }).then(function() {
        if (typeof showNotification === 'function') showNotification('✅ Categoria atualizada', pName + ': ' + window._displayCategoryName(sourceCat) + ' → ' + window._displayCategoryName(targetCat), 'success');
        setTimeout(function() { window._refreshCatMgr(tId); }, 100);
    }).catch(function(err) {
        if (typeof showNotification === 'function') showNotification('⚠️ Não foi possível atualizar a categoria', (err && err.message) || 'Tente novamente.', 'error');
    });
};

// Auto-reassign participants whose stored categories are no longer valid.
// When only one category remains per gender prefix (e.g. only "Fem C" and "Masc D"),
// that category name carries no useful information — it should be just "Fem" / "Masc".
// This function renames singleton-per-gender categories in combinedCategories AND in
// each participant's stored assignment. Called in _deleteEmptyCategory and on catmgr open.
// v2.4.10: aplica um mapa de renomeação {antiga: nova} a TODOS os jogos já
// existentes (via _collectAllMatches) e à classificação. PRESERVA o histórico —
// partidas jogadas, resultados e classificados continuam exatamente como estavam;
// só o RÓTULO da categoria nos jogos acompanha a mudança, senão eles somem da
// classificação (que filtra por m.category). Mesmo backfill que _executeMerge faz.
window._applyCategoryRenamesToMatches = function(t, renames) {
    if (!t || !renames || Object.keys(renames).length === 0) return 0;
    var n = 0;
    var apply = function(m) {
        if (m && m.category && renames[m.category] !== undefined) { m.category = renames[m.category]; n++; }
    };
    if (typeof window._collectAllMatches === 'function') {
        window._collectAllMatches(t).forEach(apply);
    } else {
        (t.rounds || []).forEach(function(r) { (r.matches || []).forEach(apply); });
        (t.matches || []).forEach(apply);
        (t.groups || []).forEach(function(g) { if (g && Array.isArray(g.matches)) g.matches.forEach(apply); });
        if (t.thirdPlaceMatch) apply(t.thirdPlaceMatch);
    }
    (t.standings || []).forEach(function(s) {
        if (s && s.category && renames[s.category] !== undefined) s.category = renames[s.category];
    });
    return n;
};

// v2.4.13: há partida JÁ JOGADA nesta categoria? Usado pra nunca remover do
// combinedCategories uma categoria com histórico (desmesclar/excluir) — senão os
// jogos viram órfãos e somem da classificação.
window._categoryHasPlayedMatches = function(t, cat) {
    if (!t || !cat) return false;
    var found = false;
    var scan = function(m) {
        if (!found && m && m.category === cat && m.winner && m.winner !== 'BYE' && !m.isBye && !m.isSitOut) found = true;
    };
    if (typeof window._collectAllMatches === 'function') {
        window._collectAllMatches(t).forEach(scan);
    } else {
        (t.matches || []).forEach(scan);
        (t.rounds || []).forEach(function(r) { (r.matches || []).forEach(scan); });
        (t.groups || []).forEach(function(g) { if (g && Array.isArray(g.matches)) g.matches.forEach(scan); });
    }
    return found;
};

function _simplifySingletonCategories(t) {
    var cats = t.combinedCategories || [];
    if (cats.length === 0) return;
    var gLabelLong = ['Misto Obrig.', 'Misto Aleat.', 'Fem', 'Masc']; // longest first
    var renames = {};
    gLabelLong.forEach(function(gp) {
        // Cats that carry a skill suffix for this gender prefix
        var withSkill = cats.filter(function(c) { return c.indexOf(gp + ' ') === 0; });
        // Cats that are the bare gender label (no skill)
        var exact = cats.filter(function(c) { return c === gp; });
        // Only rename when exactly 1 exists with a skill suffix and no bare label already
        if (withSkill.length === 1 && exact.length === 0) {
            renames[withSkill[0]] = gp;
        }
    });
    if (Object.keys(renames).length === 0) return;

    // Rename in combinedCategories
    t.combinedCategories = cats.map(function(c) { return renames[c] !== undefined ? renames[c] : c; });

    // Clear skillCategories when no category still carries a skill suffix
    var anySkillLeft = t.combinedCategories.some(function(c) {
        return gLabelLong.some(function(gp) { return c.indexOf(gp + ' ') === 0; });
    });
    if (!anySkillLeft) t.skillCategories = [];

    // Rename participant assignments to match the new names
    var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];
    parts.forEach(function(p) {
        if (typeof p !== 'object' || !p) return;
        var pCats = window._getParticipantCategories(p);
        var renamed = pCats.map(function(pc) { return renames[pc] !== undefined ? renames[pc] : pc; });
        var hasChange = pCats.some(function(pc, i) { return renamed[i] !== pCats[i]; });
        if (hasChange) window._setParticipantCategories(p, renamed);
    });

    // Keep mergeHistory names consistent
    if (t.mergeHistory) {
        t.mergeHistory.forEach(function(mh) {
            if (mh.mergedName && renames[mh.mergedName] !== undefined) mh.mergedName = renames[mh.mergedName];
        });
    }

    // v2.4.10: CRÍTICO — o rótulo da categoria nos JOGOS já jogados acompanha o
    // rename. Sem isto, renomear "Fem C" → "Fem" deixava os jogos como "Fem C" e
    // a classificação (que filtra por m.category) os excluía → resultados somem.
    // Histórico preservado; só o rótulo segue. (Era o killer silencioso do
    // Gerenciador de Categorias, que dispara este rename automaticamente.)
    window._applyCategoryRenamesToMatches(t, renames);
}

// When combinedCategories changes (via merge, delete, or form edit), participants
// can be left with stale categories like "Fem C" when only "Fem"/"Masc" remain.
// This function maps each invalid category to the single valid category that shares
// the same gender prefix, then saves if anything changed.
// Returns true if any participant was updated.
function _autoReconcileParticipantCategories(t) {
    var validCats = t.combinedCategories || [];
    if (validCats.length === 0) return false;

    var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];
    var gLabelLong = ['Misto Obrig.', 'Misto Aleat.', 'Fem', 'Masc']; // longest first for prefix match
    var changed = false;

    // Build gender→validCats index once
    var genderToValid = {};
    gLabelLong.forEach(function(gp) {
        var matches = validCats.filter(function(vc) {
            return vc === gp || vc.indexOf(gp + ' ') === 0;
        });
        if (matches.length === 1) genderToValid[gp] = matches[0];
    });

    parts.forEach(function(p) {
        if (typeof p !== 'object' || !p) return;
        var pCats = window._getParticipantCategories(p);
        var validPCats = pCats.filter(function(pc) { return validCats.indexOf(pc) !== -1; });
        if (validPCats.length === pCats.length && pCats.length > 0) return; // all valid

        // Skip participants explicitly left sem-cat by the organizer (deliberate choice).
        // Only reconcile those with stale/invalid category values.
        var explicitlyUncategorized = (p.wasUncategorized && p.categorySource === 'organizador' && pCats.length === 0);
        if (explicitlyUncategorized) return;

        // Build reassignment from invalid cats using gender prefix
        var reassigned = validPCats.slice();
        pCats.forEach(function(pc) {
            if (validCats.indexOf(pc) !== -1) return; // already valid
            var gp = null;
            for (var gi = 0; gi < gLabelLong.length; gi++) {
                if (pc === gLabelLong[gi] || pc.indexOf(gLabelLong[gi] + ' ') === 0) {
                    gp = gLabelLong[gi]; break;
                }
            }
            if (gp && genderToValid[gp] && reassigned.indexOf(genderToValid[gp]) === -1) {
                reassigned.push(genderToValid[gp]);
            }
        });

        if (reassigned.length > 0) {
            window._setParticipantCategories(p, reassigned);
            changed = true;
        }
    });

    return changed;
}

// Delete an empty category from the tournament's combinedCategories.
// Reused on the live object and on the fresh Firestore document so an older tab
// cannot restore a category or participant assignment changed elsewhere.
function _applyDeleteEmptyCategory(t, cat) {
    if (!t) return 'missing';

    var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];
    var hasParticipants = parts.some(function(p) { return typeof window._participantInCategory === 'function' && window._participantInCategory(p, cat); });
    if (hasParticipants) return 'occupied';

    // Never orphan played matches by removing their category.
    if (typeof window._categoryHasPlayedMatches === 'function' && window._categoryHasPlayedMatches(t, cat)) return 'played';

    t.combinedCategories = (t.combinedCategories || []).filter(function(c) { return c !== cat; });
    if (t.mergeHistory) t.mergeHistory = t.mergeHistory.filter(function(mh) { return mh.mergedName !== cat; });

    var _gKeyToLabel = { fem: 'Fem', masc: 'Masc', misto_aleatorio: 'Misto Aleat.', misto_obrigatorio: 'Misto Obrig.' };
    var _gLabelLong = ['Misto Obrig.', 'Misto Aleat.', 'Fem', 'Masc'];
    var _usedGenderLabels = {};
    var _usedSkills = {};
    (t.combinedCategories || []).forEach(function(c) {
        var gp = null;
        for (var gi = 0; gi < _gLabelLong.length; gi++) {
            if (c === _gLabelLong[gi] || c.indexOf(_gLabelLong[gi] + ' ') === 0) { gp = _gLabelLong[gi]; break; }
        }
        if (gp) {
            _usedGenderLabels[gp] = true;
            var skill = c.length > gp.length ? c.slice(gp.length + 1) : '';
            if (skill) _usedSkills[skill] = true;
        } else {
            _usedSkills[c] = true;
        }
    });
    if (t.skillCategories) t.skillCategories = t.skillCategories.filter(function(s) { return !!_usedSkills[s]; });
    if (t.genderCategories) t.genderCategories = t.genderCategories.filter(function(k) { return !!_usedGenderLabels[_gKeyToLabel[k] || k]; });

    _simplifySingletonCategories(t);
    _autoReconcileParticipantCategories(t);
    if (typeof window._purgeInvalidParticipantCategories === 'function') window._purgeInvalidParticipantCategories(t);
    return true;
}

window._deleteEmptyCategory = function(tId, cat) {
    var t = window._findTournamentById(tId);
    if (!t || !window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    window.FirestoreDB._callFn('deleteEmptyTournamentCategory', { tournamentId: tId, category: cat }).then(function(result) {
        var outcome = result && (result.outcome || (result.changed ? 'deleted' : 'missing'));
        if (outcome === 'occupied') { if (typeof showNotification === 'function') showNotification('⚠️ Categoria não vazia', 'Mova os participantes antes de excluir.', 'error'); return; }
        if (outcome === 'played') { if (typeof showNotification === 'function') showNotification('⚠️ Categoria com jogos disputados', 'Não dá pra excluir "' + (window._displayCategoryName ? window._displayCategoryName(cat) : cat) + '" — ela tem partidas já jogadas que seriam perdidas da classificação.', 'error'); return; }
        if (outcome !== 'deleted') return;
        if (typeof showNotification === 'function') showNotification('✅ Categoria excluída', window._displayCategoryName(cat), 'success');
        setTimeout(function() { window._refreshCatMgr(tId); }, 100);
    }).catch(function(e) { if (typeof showNotification === 'function') showNotification('Erro', (e && e.message) || 'Não foi possível excluir a categoria.', 'error'); });
};

// Unmerge a previously merged category
function _unmergeCategoryAction(tId, catName) {
    var t = window._findTournamentById(tId);
    if (!t) return;

    // Find the most recent merge that produced this category in mergeHistory
    var mergeIdx = -1;
    if (t.mergeHistory && t.mergeHistory.length > 0) {
        for (var i = t.mergeHistory.length - 1; i >= 0; i--) {
            if (t.mergeHistory[i].mergedName === catName) { mergeIdx = i; break; }
        }
    }

    if (mergeIdx !== -1) {
        // Has mergeHistory — use it
        var record = t.mergeHistory[mergeIdx];
        var _dn2 = window._displayCategoryName || function(c) { return c; };
        showAlertDialog(
            _t('cat.unmergeDialogTitle'),
            _t('cat.unmergeDialogMsg', {cat: _dn2(catName), src: _dn2(record.sourceCat), target: _dn2(record.targetCat)}),
            function() {
                _executeUnmerge(tId, mergeIdx);
            },
            { type: 'warning', confirmText: _t('btn.unmerge'), cancelText: _t('btn.cancel'), showCancel: true }
        );
        return;
    }

    // No mergeHistory — infer original categories from the name
    var skillCats = t.skillCategories || [];
    var inferredCats = [];

    if (catName.indexOf('/') !== -1) {
        // "Fem A/B" → split into "Fem A" and "Fem B"
        var spaceIdx = catName.indexOf(' ');
        if (spaceIdx !== -1) {
            var prefix = catName.substring(0, spaceIdx);
            var suffixPart = catName.substring(spaceIdx + 1);
            var suffixes = suffixPart.split('/').map(function(s) { return s.trim(); });
            suffixes.forEach(function(s) { if (s) inferredCats.push(prefix + ' ' + s); });
        } else {
            // No space — full names joined by /
            inferredCats = catName.split('/').map(function(s) { return s.trim(); });
        }
    } else if (skillCats.length > 0) {
        // Bare prefix like "Masc" → expand to "Masc A", "Masc B", etc.
        var genderPrefixes = ['Fem', 'Masc', 'Misto Aleat.', 'Misto Obrig.'];
        var isBare = genderPrefixes.indexOf(catName) !== -1;
        if (isBare) {
            skillCats.forEach(function(sc) { inferredCats.push(catName + ' ' + sc.trim()); });
        }
    }

    if (inferredCats.length < 2) {
        if (typeof showNotification === 'function') {
            showNotification(_t('auth.error'), _t('cat.unmergeError'), 'error');
        }
        return;
    }

    var _dn3 = window._displayCategoryName || function(c) { return c; };
    var _inferredCatsStr = '<strong>' + inferredCats.map(function(ic) { return _dn3(ic); }).join('</strong>, <strong>') + '</strong>';
    showAlertDialog(
        _t('cat.unmergeDialogTitle'),
        _t('cat.unmergeDialogMsgInferred', {cat: _dn3(catName), cats: _inferredCatsStr}),
        function() {
            _executeInferredUnmerge(tId, catName, inferredCats);
        },
        { type: 'warning', confirmText: _t('btn.unmerge'), cancelText: _t('btn.cancel'), showCancel: true }
    );
}

function _applyCategoryUnmerge(t, mergeIdentity) {
    if (!t || !t.mergeHistory || !mergeIdentity) return false;
    var mergeIdx = t.mergeHistory.findIndex(function(item) {
        return item && item.timestamp === mergeIdentity.timestamp && item.mergedName === mergeIdentity.mergedName && item.sourceCat === mergeIdentity.sourceCat && item.targetCat === mergeIdentity.targetCat;
    });
    if (mergeIdx < 0) return false;
    var record = t.mergeHistory[mergeIdx];
    var mergedName = record.mergedName;
    var sourceCat = record.sourceCat;
    var targetCat = record.targetCat;
    var participantMap = record.participants || {};

    var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];

    // Reassign participants back to their original categories
    // Priority: 1) mergeRecord.participants (pre-merge map), 2) p.originalCategory, 3) uncategorized
    parts.forEach(function(p) {
        if (typeof p !== 'object') return;
        var pCats = window._getParticipantCategories(p);
        var idx = pCats.indexOf(mergedName);
        if (idx === -1) return;

        // Mesma chave tipada do write em _executeMerge. Históricos antigos com
        // e-mail/nome não são reinterpretados: caem no fallback p.originalCategory.
        var pKey = window._participantEntryKey ? window._participantEntryKey(p) : '';
        // participantMap has the exact pre-merge category (sourceCat or targetCat)
        var fromMap = participantMap[pKey] || '';
        var fromOrig = p.originalCategory || '';

        // Determine restore target: prefer mergeRecord map, fallback to originalCategory
        var restoreTo = '';
        if (fromMap && (fromMap === sourceCat || fromMap === targetCat)) {
            restoreTo = fromMap;
        } else if (fromOrig && (fromOrig === sourceCat || fromOrig === targetCat)) {
            restoreTo = fromOrig;
        }

        if (restoreTo) {
            // Restore to the pre-merge category
            pCats[idx] = restoreTo;
            window._setParticipantCategories(p, pCats);
            // Clear originalCategory if it matches (participant is back to their original)
            if (p.originalCategory === restoreTo) {
                delete p.originalCategory;
            }
        } else {
            // No original info — set as uncategorized (remove merged cat)
            pCats.splice(idx, 1);
            if (pCats.length === 0) {
                window._setParticipantCategories(p, []);
                p.wasUncategorized = true;
            } else {
                window._setParticipantCategories(p, pCats);
            }
        }
    });

    // Restore combinedCategories: add back source and target. v2.4.13: NÃO remover
    // a categoria mesclada se ela tiver jogos JÁ JOGADOS — senão esses jogos viram
    // órfãos e somem da classificação. Histórico preservado: os jogos disputados
    // como mesclados continuam contando na categoria mesclada; as próximas rodadas
    // usam as categorias separadas. (Confronto entre categorias diferentes não tem
    // como ser remanejado pra uma única — fica na mesclada, que é onde foi jogado.)
    var _keepMerged = window._categoryHasPlayedMatches(t, mergedName);
    var cats = t.combinedCategories || [];
    var newCats = cats.filter(function(c) { return c !== mergedName || _keepMerged; });
    if (newCats.indexOf(sourceCat) === -1) newCats.push(sourceCat);
    if (newCats.indexOf(targetCat) === -1) newCats.push(targetCat);
    t.combinedCategories = newCats;

    // Remove this merge record from history
    t.mergeHistory.splice(mergeIdx, 1);

    return true;
}

function _executeUnmerge(tId, mergeIdx) {
    var t = window._findTournamentById(tId);
    if (!t || !t.mergeHistory || !t.mergeHistory[mergeIdx]) return;
    var record = t.mergeHistory[mergeIdx];
    var mergeIdentity = { timestamp: record.timestamp, mergedName: record.mergedName, sourceCat: record.sourceCat, targetCat: record.targetCat };
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    window.FirestoreDB._callFn('undoTournamentCategoryMerge', { tournamentId: tId, mergeIdentity: mergeIdentity }).then(function(result) {
        if (!result || !result.changed) return;
        if (typeof showNotification === 'function') showNotification(_t('cat.unmerged'), _t('cat.unmergedMsg', { merged: mergeIdentity.mergedName, src: mergeIdentity.sourceCat, target: mergeIdentity.targetCat }), 'success');
        setTimeout(function() { window._refreshCatMgr(tId); }, 100);
    }).catch(function(e) { if (typeof showNotification === 'function') showNotification('Erro', (e && e.message) || 'Não foi possível desfazer a mesclagem.', 'error'); });
}

// Reapply an inferred undo to a fresh snapshot when no historical merge record exists.
function _applyInferredCategoryUnmerge(t, mergedName, inferredCats) {
    if (!t || !Array.isArray(inferredCats) || inferredCats.length < 2) return false;

    var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];
    var _hasMerged = (t.combinedCategories || []).indexOf(mergedName) !== -1 || parts.some(function(p) {
        return p && typeof p === 'object' && window._getParticipantCategories(p).indexOf(mergedName) !== -1;
    });
    if (!_hasMerged) return false;

    // Restore participants to their original categories using p.originalCategory
    parts.forEach(function(p) {
        if (typeof p !== 'object') return;
        var pCats = window._getParticipantCategories(p);
        var idx = pCats.indexOf(mergedName);
        if (idx === -1) return;

        // p.originalCategory (shown in parentheses) tells us where the participant came from
        var origCat = p.originalCategory || '';
        if (origCat && inferredCats.indexOf(origCat) !== -1) {
            // Restore to the original category shown in parentheses
            pCats[idx] = origCat;
            window._setParticipantCategories(p, pCats);
            delete p.originalCategory;
        } else {
            // No matching original — set as uncategorized for manual reassignment
            pCats.splice(idx, 1);
            if (pCats.length === 0) {
                window._setParticipantCategories(p, []);
                p.wasUncategorized = true;
            } else {
                window._setParticipantCategories(p, pCats);
            }
        }
    });

    // Restore combinedCategories: add back inferred originals. v2.4.13: manter a
    // categoria mesclada se tiver jogos JÁ JOGADOS (não orfanar histórico).
    var _keepMergedInf = window._categoryHasPlayedMatches(t, mergedName);
    var cats = t.combinedCategories || [];
    var newCats = cats.filter(function(c) { return c !== mergedName || _keepMergedInf; });
    inferredCats.forEach(function(ic) {
        if (newCats.indexOf(ic) === -1) newCats.push(ic);
    });
    t.combinedCategories = newCats;

    // Remove any mergeHistory entries for this merged name (cleanup)
    if (t.mergeHistory) {
        t.mergeHistory = t.mergeHistory.filter(function(mh) { return mh.mergedName !== mergedName; });
    }

    return true;
}

// Unmerge without mergeHistory — infer from name pattern
function _executeInferredUnmerge(tId, mergedName, inferredCats) {
    var t = window._findTournamentById(tId);
    if (!t || !window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    window.FirestoreDB._callFn('undoInferredTournamentCategoryMerge', { tournamentId: tId, mergedName: mergedName, inferredCats: inferredCats }).then(function(result) {
        if (!result || !result.changed) return;
        if (typeof showNotification === 'function') showNotification(_t('cat.unmerged'), _t('cat.unmergedInferredMsg', { merged: mergedName, cats: inferredCats.join(' + ') }), 'success');
        setTimeout(function() { window._refreshCatMgr(tId); }, 100);
    }).catch(function(e) { if (typeof showNotification === 'function') showNotification('Erro', (e && e.message) || 'Não foi possível desfazer a mesclagem.', 'error'); });
}

// Assign an uncategorized participant to a category (manual by organizer)
/* A mutação não pode usar o rótulo que aparece no card. Toda inscrição criada
 * hoje carrega UID ou manualParticipantId; `legacyName` existe exclusivamente
 * para documentos antigos sem nenhum ID. A Function ainda exige que ele case
 * UMA única vaga e materializa o ID antes de gravar a categoria. */
function _assignmentParticipantIdentity(p) {
    if (typeof p === 'string') {
        var rawLegacyName = p.trim();
        return rawLegacyName ? { legacyName: rawLegacyName } : null;
    }
    if (!p || typeof p !== 'object') return null;
    var uid = String(p.uid || '').trim();
    var manualParticipantId = String(p.manualParticipantId || p.manualId || '').trim();
    if (uid && !manualParticipantId) return { uid: uid };
    if (manualParticipantId && !uid) return { manualParticipantId: manualParticipantId };
    if (uid || manualParticipantId) return null;
    var legacyName = String(p.displayName || p.name || '').trim();
    return legacyName ? { legacyName: legacyName } : null;
}

// A projeção visual mantém `category` como rótulo para não obrigar cada card
// antigo a conhecer os IDs internos. Em torneio já migrado, porém, toda
// alteração administrativa precisa voltar pela porta canônica com `categoryId`.
// Esta ponte fica concentrada aqui para que nenhuma ação de drag-and-drop volte
// a usar texto visível como chave de banco.
function _isCanonicalCategoryRoster(t) {
    return !!(t && t.canonicalRegistrationMigration && t.canonicalRegistrationMigration.fingerprint);
}
// Portas secundárias (Inscritos e Análise) também precisam reconhecer o roster
// migrado. Expor apenas a pergunta, em vez de cada tela repetir a heurística,
// evita que um novo marcador canônico deixe uma delas voltar ao writer legado.
window._isCanonicalCategoryRoster = _isCanonicalCategoryRoster;

function _canonicalCategoryIdForDisplay(t, value) {
    var raw = String(value || '').trim();
    if (!raw || !t || !Array.isArray(t.categoryDefinitions)) return '';
    var definition = t.categoryDefinitions.find(function(def) {
        return def && (String(def.id || '') === raw || String(def.label || '') === raw);
    });
    return definition ? String(definition.id || '') : '';
}
window._canonicalCategoryIdForDisplay = _canonicalCategoryIdForDisplay;

function _reclassifyCanonicalCategory(t, tId, participant, targetCategory, sourceCategory) {
    var identity = _assignmentParticipantIdentity(participant);
    // `legacyName` só existe para o compatível legado: nenhuma inscrição
    // canônica pode ser escolhida por nome.
    if (!identity || identity.legacyName) {
        return Promise.reject(new Error('inscrição canônica sem identidade estável'));
    }
    // A projeção visual pode carregar o rótulo legado em categoryId (ou um ID
    // antigo) enquanto categoryDefinitions já contém os IDs tipados atuais.
    // Sempre tente resolver pelo mapa canônico antes de enviar à Function;
    // enviar esse rótulo como ID produz exatamente "categoryId desconhecido".
    var fromRaw = String((participant && participant.categoryId) || '').trim() || String(sourceCategory || '').trim();
    var fromCategoryId = _canonicalCategoryIdForDisplay(t, fromRaw) || fromRaw;
    var toCategoryId = _canonicalCategoryIdForDisplay(t, targetCategory);
    if (!fromCategoryId || !toCategoryId) {
        return Promise.reject(new Error('categoria canônica sem ID tipado'));
    }
    if (fromCategoryId === toCategoryId) return Promise.resolve({ ok: true, outcome: 'unchanged' });
    var payload = {
        tournamentId: tId,
        // O sandbox usa a MESMA porta canônica; só a coleção física muda no
        // servidor. Nunca gravar uma edição do clone no torneio original.
        sandbox: !!(t && t.isSandbox === true),
        fromCategoryId: fromCategoryId,
        toCategoryId: toCategoryId
    };
    if (identity.uid) payload.userUid = identity.uid;
    else payload.manualParticipantId = identity.manualParticipantId;
    return window.FirestoreDB._callFn('reclassifyCanonicalRegistration', payload);
}
window._reclassifyCanonicalCategory = _reclassifyCanonicalCategory;

function _assignParticipantCategory(tId, pIdx, category) {
    var t = window._findTournamentById(tId);
    if (!t || !t.participants) return;
    var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants);
    if (pIdx < 0 || pIdx >= parts.length) return;
    var p = parts[pIdx];
    var pName = typeof p === 'string' ? p : (p.displayName || p.name || '');
    var identity = _assignmentParticipantIdentity(p);
    if (!identity) return;
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    if (_isCanonicalCategoryRoster(t)) {
        // Uma inscrição canônica nasce com categoria tipada; portanto uma vaga
        // realmente "sem categoria" indica dado incompleto, não autorização
        // para criar um registro por nome no navegador.
        if (typeof showNotification === 'function') showNotification('⚠️ Inscrição sem categoria', 'Reabra ou corrija a inscrição pelo fluxo canônico antes de atribuí-la.', 'error');
        return;
    }
    window.FirestoreDB._callFn('applyEnrollmentAssignments', { tournamentId: tId, sport: t.sport || '', edits: [Object.assign(identity, { category: category, markWasUncategorized: true, notifyCategory: true })] })
        .then(function() { if (typeof showNotification === 'function') showNotification(_t('cat.assigned'), _t('cat.assignedMsg', { name: pName, cat: window._displayCategoryName(category) }), 'success'); setTimeout(function() { window._refreshCatMgr(tId); }, 100); })
        .catch(function(e) { if (typeof showNotification === 'function') showNotification('Erro', (e && e.message) || 'Não foi possível atribuir a categoria.', 'error'); });
}

// Category assignment notification
function _addCategoryNotification(t, participant, category) {
    if (!t || !participant) return;
    // Identidade = uid (varredura uid, Parte 6). targetUid é a chave canônica;
    // Pega o UID primário da entrada (solo: uid; dupla: capitão p1Uid).
    var pUid = participant.uid || participant.p1Uid || '';
    if (!pUid) return;

    // Initialize notifications array if needed
    if (!t.categoryNotifications) t.categoryNotifications = [];

    /* ⛔ O E-MAIL NÃO ENTRA AQUI (2.0.102) ────────────────────────────────────────
     * O documento do torneio é lido SEM LOGIN quando `isPublic == true` — conferido
     * contra o Firestore de produção em 26/ago: `GET .../tournaments/{id}` sem cabeçalho
     * de autenticação devolveu HTTP 200 e 61 e-mails. E regra do Firestore NÃO esconde
     * campo: a leitura é o documento inteiro ou nada. Ou seja, a única forma de o e-mail
     * não vazar é ele não estar aqui.
     * `categoryNotifications` sozinho respondia por 84 ocorrências / 60 e-mails distintos
     * — de longe a maior fonte, e a mais fácil: o próprio comentário acima diz que
     * `targetUid` é a chave canônica e o e-mail é só fallback de doc legado.
     * O registro CONTINUA sendo criado (o dono desligou a tela em 31/jul mas mandou
     * guardar o histórico: "voltaremos a isso depois") — só não carrega mais o e-mail.
     * ⚠️ Quem tem uid é identificado por uid; quem não tem fica pelo nome, que já
     * aparece na lista de inscritos do mesmo documento — não acrescenta exposição. */
    t.categoryNotifications.push({
        targetUid: pUid,
        targetName: participant.displayName || participant.name || '',
        category: category,
        source: participant.categorySource || 'organizador',
        timestamp: Date.now(),
        read: false
    });
}

// Auto-assign categories based on participant profile gender
// Helper: resolve eligible categories for a participant using gender, age and skill.
// Mirrors the logic of _resolveEnrollmentCategory but reads from the participant
// object (p.gender, p.birthDate, p.skillBySport, p.defaultCategory) instead of
// window.AppStore.currentUser so it works for every participant, not just the
// logged-in one.
function _eligibleCatsForParticipant(p, allCats, tSport) {
    if (!allCats || allCats.length === 0) return [];
    var eligible = allCats.slice();

    var allGenderPrefixes = ['fem', 'masc', 'misto aleat.', 'misto obrig.'];
    var genderPrefixMap = { fem: 'fem', masc: 'masc', misto_aleatorio: 'misto aleat.', misto_obrigatorio: 'misto obrig.' };

    // ── 1. Gênero ─────────────────────────────────────────────────────────────
    var pGender = window._pGender(p) || ''; // v1.3.39: perfil-first (uid), fallback gravado
    if (pGender && typeof window._userGenderToCatCodes === 'function') {
        var validGenderCodes = window._userGenderToCatCodes(pGender);
        if (validGenderCodes && validGenderCodes.length > 0) {
            var gFiltered = eligible.filter(function(cat) {
                var hasGenderPrefix = allGenderPrefixes.some(function(gp) { return cat.toLowerCase().startsWith(gp); });
                if (!hasGenderPrefix) return true; // no gender prefix = open to everyone
                return validGenderCodes.some(function(code) {
                    return cat.toLowerCase().startsWith(genderPrefixMap[code] || code);
                });
            });
            if (gFiltered.length > 0) eligible = gFiltered;
        }
    }
    if (eligible.length === 1) return eligible;

    // ── 2. Idade ──────────────────────────────────────────────────────────────
    var birthDate = window._pBirth(p) || ''; // v1.3.39: perfil-first (uid), fallback gravado
    if (birthDate) {
        var bd = new Date(birthDate);
        if (!isNaN(bd.getTime())) {
            var now = new Date();
            var age = now.getFullYear() - bd.getFullYear();
            if (now.getMonth() < bd.getMonth() || (now.getMonth() === bd.getMonth() && now.getDate() < bd.getDate())) age--;
            var ageBuckets = [];
            eligible.forEach(function(cat) {
                var m = cat.match(/(\d+)\+/);
                if (m) { var v = parseInt(m[1]); if (ageBuckets.indexOf(v) === -1) ageBuckets.push(v); }
            });
            if (ageBuckets.length > 0) {
                ageBuckets.sort(function(a, b) { return b - a; });
                var myBucket = null;
                for (var bi = 0; bi < ageBuckets.length; bi++) {
                    if (age >= ageBuckets[bi]) { myBucket = ageBuckets[bi]; break; }
                }
                if (myBucket !== null) {
                    var byAge = eligible.filter(function(cat) { return cat.indexOf(myBucket + '+') !== -1; });
                    if (byAge.length > 0) eligible = byAge;
                } else {
                    var noAge = eligible.filter(function(cat) { return !cat.match(/\d+\+/); });
                    if (noAge.length > 0) eligible = noAge;
                }
            }
        }
    }
    if (eligible.length === 1) return eligible;

    // ── 3. Habilidade ─────────────────────────────────────────────────────────
    var profileSkill = null;
    var _smB = window._pSkillMap(p); // v1.3.39: perfil-first (uid), fallback gravado
    if (_smB && tSport) {
        var raw = _smB[tSport];
        if (raw) profileSkill = String(raw).trim().toUpperCase();
    }
    if (!profileSkill && window._pDefaultCat(p)) {
        profileSkill = String(window._pDefaultCat(p)).trim().toUpperCase();
    }
    if (profileSkill) {
        var skillFiltered = eligible.filter(function(cat) {
            return cat.split(' ').some(function(tok) { return tok.toUpperCase() === profileSkill; });
        });
        if (skillFiltered.length > 0) eligible = skillFiltered;
    }

    return eligible;
}

window._autoAssignCategories = function(tId, _preloadedT, opts) {
    var t = _preloadedT || window._findTournamentById(tId);
    if (!t) return 0;

    var allCats = window._getTournamentCategories ? window._getTournamentCategories(t) : (t.combinedCategories || []);
    var genderCats = t.genderCategories || [];
    if (allCats.length === 0 && genderCats.length === 0) return 0;

    var parts = t.participants ? (Array.isArray(t.participants) ? t.participants : Object.values(t.participants)) : [];
    if (parts.length === 0) return 0;

    // v2.4.29: ANTES de encaixar por perfil, remove categorias mortas/abandonadas
    // que ficaram nos participantes (ex.: "Fem TOP 500" num torneio que virou C/D).
    // Quem fica sem categoria válida é reencaixado pelo perfil logo abaixo; quem
    // não tiver dado de perfil segue sem categoria (e o sorteio põe na mais fraca).
    var purged = (typeof window._purgeInvalidParticipantCategories === 'function')
        ? window._purgeInvalidParticipantCategories(t) : 0;

    var tSport = t.sport ? String(t.sport).trim() : null;
    var assigned = 0;

    parts.forEach(function(p) {
        if (typeof p !== 'object') return;

        if (p.categorySource === 'organizador') return;

        var existingCats = window._getParticipantCategories ? window._getParticipantCategories(p) : (p.categories || (p.category ? [p.category] : []));
        var hasValidCat = existingCats.some(function(c) { return allCats.indexOf(c) !== -1; });
        if (hasValidCat) return;

        var hasAnyProfileData = window._pGender(p) || window._pBirth(p) || window._pSkillMap(p) || window._pDefaultCat(p);
        if (!hasAnyProfileData) return;

        var eligible = _eligibleCatsForParticipant(p, allCats, tSport);
        if (eligible.length === 0) return;

        var groups = typeof window._groupEligibleCategories === 'function'
            ? window._groupEligibleCategories(eligible)
            : { exclusive: eligible, nonExclusive: [] };

        var autoAssigned = [];
        if (groups.exclusive.length === 1) autoAssigned.push(groups.exclusive[0]);
        autoAssigned = autoAssigned.concat(groups.nonExclusive);

        if (autoAssigned.length > 0) {
            if (typeof window._setParticipantCategories === 'function') {
                window._setParticipantCategories(p, autoAssigned);
            } else {
                p.categories = autoAssigned;
                p.category = autoAssigned[0];
            }
            p.categorySource = 'perfil';
            p.wasUncategorized = true;
            autoAssigned.forEach(function(cat) {
                try { _addCategoryNotification(t, p, cat); } catch (_e) {}
            });
            assigned++;
        }
    });

    var didMutate = assigned > 0 || purged > 0;
    if (opts) opts.didMutate = didMutate;
    if (didMutate && !Array.isArray(t.participants)) t.participants = parts;

    return assigned;
};

// Async version: loads Firestore profiles for participants missing profile data,
// then runs the sync auto-assign. Caller should fire-and-forget.
window._autoAssignCategoriesAsync = async function(tId) {
    tId = String(tId || '').trim();
    if (!tId || !window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return 0;
    // Perfil e torneio são lidos no servidor: a interface não combina snapshots
    // nem persiste uma cópia potencialmente defasada da inscrição.
    var result = await window.FirestoreDB._callFn('autoAssignTournamentCategories', { tournamentId: tId });
    if (result && result.changed) {
        setTimeout(function() { window._refreshCatMgr(tId); }, 100);
    }
    try {
        var fresh = window._findTournamentById(tId);
        if (fresh) await window._dispatchCategoryDataRequests(fresh);
    } catch (_e) { window._warn('[catDataReq] falhou', _e); }
    return Number(result && result.assigned) || 0;
};

// v2.3.92: comunicação automática FUNDAMENTAL pros inscritos que não puderam ser
// encaixados em nenhuma categoria por falta de dado no perfil (gênero/habilidade/
// idade). Diz QUAL dado falta, vai pelos canais que o usuário escolheu
// (plataforma/email/WhatsApp via _sendUserNotification) e registra data/hora no
// participante (mostrada na Análise de Inscritos). Dedup: só reenvia se o conjunto
// de campos faltantes mudou.
function _categoryCommIdentity(p) {
    if (!p || typeof p !== 'object') return '';
    return p.uid || p.p1Uid || p.displayName || p.name || '';
}

// Persist only communication markers on the fresh participant. The notification
// itself was already sent; this prevents an old tab from restoring the roster.
function _applyCategoryCommUpdates(t, updates) {
    if (!t || !updates || !updates.length) return false;
    var freshParts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    var changed = false;
    updates.forEach(function(update) {
        var p = freshParts.find(function(candidate) { return _categoryCommIdentity(candidate) === update.identity; });
        if (!p) return;
        if (update.clear) {
            if (p.categoryCommPending) { delete p.categoryCommPending; changed = true; }
            return;
        }
        p.categoryCommAt = update.at;
        p.categoryCommFields = update.fields.slice();
        p.categoryCommPending = update.pending;
        changed = true;
    });
    if (changed && !Array.isArray(t.participants)) t.participants = freshParts;
    return changed;
}

window._dispatchCategoryDataRequests = async function(t) {
    if (!t) return 0;
    var allCats = (typeof window._getTournamentCategories === 'function') ? window._getTournamentCategories(t) : (t.combinedCategories || []);
    if (!Array.isArray(allCats) || allCats.length === 0) return 0;
    var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    if (parts.length === 0) return 0;

    var tName = t.name || 'torneio';
    var sent = 0, updates = [];
    for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        if (!p || typeof p !== 'object') continue;
        var identity = _categoryCommIdentity(p);
        if (!identity) continue;
        var existing = (typeof window._getParticipantCategories === 'function') ? window._getParticipantCategories(p) : (p.categories || (p.category ? [p.category] : []));
        var hasValid = existing.some(function(c) { return allCats.indexOf(c) !== -1; });
        if (hasValid) {
            if (p.categoryCommAt) { delete p.categoryCommPending; updates.push({ identity: identity, clear: true }); }
            continue;
        }
        var mf = window._categoryMissingFields(p, t);
        if (!mf.missing || mf.missing.length === 0) continue;
        var uid = p.uid || p.p1Uid || null;
        if (!uid) continue;
        var fieldKey = mf.missing.slice().sort().join(',');
        if (p.categoryCommPending === fieldKey) continue;
        var nowIso = new Date().toISOString();
        var faltam = mf.missing.join(', ');
        try {
            await window._sendUserNotification(uid, { type: 'category-data-request', level: 'fundamental', tournamentId: String(t.id), tournamentName: tName, openProfile: true, missingFields: mf.missing, message: 'Para confirmar sua inscrição em "' + tName + '", complete no seu perfil: ' + faltam + '. Toque em "Abrir meu perfil".' });
            p.categoryCommAt = nowIso;
            p.categoryCommFields = mf.missing.slice();
            p.categoryCommPending = fieldKey;
            updates.push({ identity: identity, at: nowIso, fields: mf.missing.slice(), pending: fieldKey });
            sent++;
        } catch (e) { window._warn('[catDataReq] envio falhou p/ uid ' + uid, e); }
    }
    if (updates.length && window.FirestoreDB && typeof window.FirestoreDB._callFn === 'function') {
        try {
            await window.FirestoreDB._callFn('applyCategoryCommunicationMarkers', { tournamentId: String(t.id), updates: updates });
        } catch (e) { window._warn('[catDataReq] não gravou marcadores no servidor', e); }
    }
    return sent;
};

// ════════════════════════════════════════════════════════════════════════════
// Normalização disparada pela tela, mas executada exclusivamente no servidor.
// Cada torneio é solicitado uma vez por sessão de tela; a Function é idempotente e
// relê o documento fresco antes de alterar qualquer campo.
var _categoryNormalizationRequested = {};
window._requestTournamentCategoryNormalization = function(tId) {
    tId = String(tId || '').trim();
    if (!tId || _categoryNormalizationRequested[tId]) return;
    if (_isCanonicalCategoryRoster(window._findTournamentById(tId))) return;
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    _categoryNormalizationRequested[tId] = true;
    window.FirestoreDB._callFn('normalizeTournamentCategories', { tournamentId: tId }).then(function(result) {
        if (result && result.changed) {
            setTimeout(function() { window._refreshCatMgr(tId); }, 100);
        }
    }).catch(function(err) {
        delete _categoryNormalizationRequested[tId];
        window._warn('[categories] normalização no servidor falhou', err);
    });
};

// v2.4.28: inscrito SEM categoria válida entra na categoria MAIS FRACA no sorteio
// ════════════════════════════════════════════════════════════════════════════
// Regra do dono (Confra, jun/2026): no sorteio, qualquer participante que não
// esteja em NENHUMA categoria VÁLIDA do torneio (combinedCategories) — seja por
// não ter dado no perfil, seja por carregar uma categoria que não existe mais
// (ex.: "Fem TOP 500" num torneio cujas categorias viraram C/D) — é colocado na
// categoria mais fraca elegível. Pode subir depois (organizador / aprovação de
// perfil), nunca descer sozinho. SEM isso, _computeStandings(t, cat) filtra esses
// inscritos pra fora de TODA rodada e eles ficam de fora do sorteio — foi o
// desastre da Confra de 11/jun (≈56 de 83 inscritos sem jogo).

// v2.4.29: remove dos participantes QUALQUER categoria que não existe mais no
// torneio (criada e depois apagada — ex.: "Fem TOP 500" personalizada/abandonada).
// Categoria morta NÃO permanece: sobra só a(s) válida(s); se não sobrar nenhuma,
// o participante fica SEM categoria (e o auto-assign por perfil / sorteio cuidam
// dele depois). Vale até pra quem foi posto na categoria morta pelo organizador —
// não há como honrar "está na TOP 500" se a TOP 500 não existe mais. Não salva
// (o chamador persiste). Retorna nº de participantes limpos.
window._purgeInvalidParticipantCategories = function(t) {
    if (!t) return 0;
    var validCats = (typeof window._getTournamentCategories === 'function')
        ? window._getTournamentCategories(t) : (t.combinedCategories || []);
    if (!Array.isArray(validCats) || validCats.length === 0) return 0;
    var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    var changed = 0;
    parts.forEach(function(p) {
        if (!p || typeof p !== 'object') return;
        var cats = (typeof window._getParticipantCategories === 'function')
            ? window._getParticipantCategories(p) : (p.categories || (p.category ? [p.category] : []));
        if (!cats || cats.length === 0) return;
        var valid = cats.filter(function(c) { return validCats.indexOf(c) !== -1; });
        if (valid.length === cats.length) return; // nada inválido a remover
        if (typeof window._setParticipantCategories === 'function') window._setParticipantCategories(p, valid);
        else { p.categories = valid; p.category = valid[0] || ''; }
        if (valid.length === 0) {
            // A categoria morta era a única → fica "sem categoria". Limpa marcações
            // pra que o auto-assign por perfil e o sorteio tratem como inscrito sem
            // categoria (e reencaixem pelo perfil ou na mais fraca).
            delete p.autoWeakestCat;
            delete p.wasUncategorized;
            delete p.staleCat;
            if (p.categorySource === 'organizador' || p.categorySource === 'perfil' ||
                p.categorySource === 'auto_fraca' || p.categorySource === 'inscricao' ||
                p.categorySource === 'perfil_aprovado') {
                delete p.categorySource;
            }
        }
        changed++;
    });
    if (changed > 0 && !Array.isArray(t.participants)) t.participants = parts;
    return changed;
};

// Categoria VÁLIDA mais fraca que o participante é elegível a ocupar. Respeita
// gênero/idade/habilidade do perfil (via _eligibleCatsForParticipant): se o perfil
// indica uma habilidade específica, ela já estreita a elegibilidade e a "mais
// fraca elegível" vira a própria. Sem dado discriminante → mais fraca geral.
window._weakestEligibleCategory = function(p, t) {
    var validCats = (typeof window._getTournamentCategories === 'function')
        ? window._getTournamentCategories(t) : (t.combinedCategories || []);
    if (!Array.isArray(validCats) || validCats.length === 0) return null;
    var tSport = t.sport ? String(t.sport).trim() : null;
    var eligible = _eligibleCatsForParticipant(p, validCats, tSport);
    if (!eligible || eligible.length === 0) eligible = validCats.slice();
    var sorted = (typeof window._sortCategoriesBySkillOrder === 'function')
        ? window._sortCategoriesBySkillOrder(eligible.slice(), t.skillCategories)
        : eligible.slice();
    // Mais fraca = último na ordem do organizador (A < B < C < D < FUN).
    return sorted.length ? sorted[sorted.length - 1] : null;
};

// Atribui a categoria mais fraca aos inscritos sem categoria VÁLIDA do torneio.
// Idempotente: só toca em quem está sem categoria válida (uncategorized OU com
// categoria morta). Marca categorySource:'auto_fraca' + autoWeakestCat (o "piso":
// nunca desce abaixo disso) + wasUncategorized. Preserva a categoria inválida
// antiga em staleCat (recuperável). NÃO salva — o chamador (o sorteio) persiste t
// depois. Retorna nº de atribuições.
window._assignUncategorizedToWeakest = function(t) {
    if (!t) return 0;
    var validCats = (typeof window._getTournamentCategories === 'function')
        ? window._getTournamentCategories(t) : (t.combinedCategories || []);
    if (!Array.isArray(validCats) || validCats.length === 0) return 0; // torneio sem categorias → todos jogam
    var parts = Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
    if (parts.length === 0) return 0;
    var assigned = 0;
    parts.forEach(function(p) {
        if (!p || typeof p !== 'object') return;
        var existing = (typeof window._getParticipantCategories === 'function')
            ? window._getParticipantCategories(p) : (p.categories || (p.category ? [p.category] : []));
        var validHeld = existing.filter(function(c) { return validCats.indexOf(c) !== -1; });
        if (validHeld.length > 0) return; // já tem categoria válida → não mexe
        var weakest = window._weakestEligibleCategory(p, t);
        if (!weakest) return;
        // Categoria morta/abandonada NÃO permanece — é substituída pela mais fraca.
        if (typeof window._setParticipantCategories === 'function') {
            window._setParticipantCategories(p, [weakest]);
        } else {
            p.categories = [weakest]; p.category = weakest;
        }
        p.categorySource = 'auto_fraca';
        p.autoWeakestCat = weakest;   // piso: nunca desce abaixo
        p.wasUncategorized = true;
        assigned++;
    });
    if (assigned > 0 && !Array.isArray(t.participants)) t.participants = parts;
    return assigned;
};

// ── Mudança de categoria via perfil → aprovação do organizador ───────────────
// Categoria que o PERFIL atual implica de forma ÚNICA no torneio. Retorna a
// categoria (string) só quando o perfil aponta pra exatamente UMA categoria
// exclusiva válida; null quando ambíguo (não dá pra inferir mudança automática).
window._profileImpliedCategory = function(profileLike, t) {
    var validCats = (typeof window._getTournamentCategories === 'function')
        ? window._getTournamentCategories(t) : (t.combinedCategories || []);
    if (!Array.isArray(validCats) || validCats.length === 0) return null;
    var tSport = t.sport ? String(t.sport).trim() : null;
    var eligible = _eligibleCatsForParticipant(profileLike, validCats, tSport);
    if (!eligible || eligible.length === 0) return null;
    var grouped = (typeof window._groupEligibleCategories === 'function')
        ? window._groupEligibleCategories(eligible) : { exclusive: eligible, nonExclusive: [] };
    var pool = grouped.exclusive.length > 0 ? grouped.exclusive : eligible;
    return pool.length === 1 ? pool[0] : null; // só infere quando é inequívoco
};

// Chamado após o usuário salvar o perfil. Pra cada torneio NÃO encerrado em que
// ele é participante e que tem categorias, se o perfil agora implica UMA categoria
// diferente da atual, NÃO muda direto: cria pedido pendente + notifica o
// organizador pra aprovar. Regra do dono: "se a pessoa mudar a categoria no perfil
// depois de já estar numa categoria no torneio, o organizador é notificado e
// precisa aprovar." Dedup por uid; pedido pro mesmo destino não duplica.
// v2.4.35: rank de habilidade de uma categoria (menor = mais FORTE; -1 = sem
// token de skill). skillCategories vem ordenado do mais forte pro mais fraco
// (ex.: ['C','D'] → C rank 0, D rank 1). Usado pra distinguir subida (não pede
// aprovação) de rebaixamento (pede aprovação do organizador).
function _skillRankOfCat(cat, t) {
    if (!cat) return -1;
    var skillRef = (Array.isArray(t.skillCategories) && t.skillCategories.length) ? t.skillCategories : ['A', 'B', 'C', 'D', 'FUN'];
    var tk = (typeof window._categoryAxisTokens === 'function') ? window._categoryAxisTokens(cat, skillRef) : null;
    var sk = (tk && tk.skill) ? String(tk.skill).toUpperCase() : null;
    if (!sk) return -1;
    return skillRef.map(function(s){ return String(s).toUpperCase(); }).indexOf(sk);
}

// Núcleo compartilhado: a decisão é pura sobre a cópia transacional do torneio.
// O browser apenas solicita a Function; nenhuma mudança de perfil escreve o torneio localmente.
function _profileCategoryParts(t) {
    return Array.isArray(t.participants) ? t.participants : Object.values(t.participants || {});
}
function _profileCategoryMember(parts, uid) {
    return parts.find(function(p) {
        if (!p || typeof p !== 'object') return false;
        var ids = (typeof window._participantUids === 'function') ? window._participantUids(p) : [p.uid].filter(Boolean);
        return ids.indexOf(uid) !== -1;
    }) || null;
}
function _setProfileCategory(me, cat, source) {
    if (typeof window._setParticipantCategories === 'function') window._setParticipantCategories(me, [cat]);
    else { me.categories = [cat]; me.category = cat; }
    me.categorySource = source;
    delete me.wasUncategorized; delete me.autoWeakestCat; delete me.staleCat;
}
function _syncProfileCategoryCore(t, profileLike, uid, nowIso) {
    if (!t || (t.status || 'open') === 'finished') return { changed: false, action: 'ignored' };
    var validCats = (typeof window._getTournamentCategories === 'function') ? window._getTournamentCategories(t) : (t.combinedCategories || []);
    if (!Array.isArray(validCats) || !validCats.length) return { changed: false, action: 'ignored' };
    var parts = _profileCategoryParts(t), me = _profileCategoryMember(parts, uid);
    if (!me) return { changed: false, action: 'not-participant' };
    profileLike = profileLike || {};
    var basis = { gender: profileLike.gender || me.gender, birthDate: profileLike.birthDate || me.birthDate, skillBySport: profileLike.skillBySport || me.skillBySport, defaultCategory: profileLike.defaultCategory || me.defaultCategory };
    var implied = window._profileImpliedCategory(basis, t);
    if (!implied) return { changed: false, action: 'ambiguous' };
    var current = (typeof window._getParticipantCategories === 'function') ? window._getParticipantCategories(me) : (me.categories || (me.category ? [me.category] : []));
    var currentValid = current.filter(function(c) { return validCats.indexOf(c) !== -1; });
    if (currentValid.indexOf(implied) !== -1) return { changed: false, action: 'unchanged' };
    var fromCat = currentValid[0] || '', isDemotion = false;
    if (fromCat) { var rNew = _skillRankOfCat(implied, t), rCur = _skillRankOfCat(fromCat, t); if (rNew >= 0 && rCur >= 0 && rNew > rCur) isDemotion = true; }
    var requests = Array.isArray(t.categoryChangeRequests) ? t.categoryChangeRequests : [];
    if (!isDemotion) {
        _setProfileCategory(me, implied, 'perfil');
        t.categoryChangeRequests = requests.filter(function(r) { return !(r && r.uid === uid && r.status === 'pending'); });
        if (!Array.isArray(t.participants)) t.participants = parts;
        return { changed: true, action: 'direct', uid: uid, fromCat: fromCat, toCat: implied, playerName: me.displayName || me.name || profileLike.displayName || 'Participante' };
    }
    var pendingSame = requests.some(function(r) { return r && r.uid === uid && r.status === 'pending' && r.toCat === implied; });
    if (pendingSame) return { changed: false, action: 'already-pending' };
    var request = { uid: uid, playerName: me.displayName || me.name || profileLike.displayName || 'Participante', fromCat: fromCat, toCat: implied, requestedAt: nowIso, status: 'pending' };
    t.categoryChangeRequests = requests.filter(function(r) { return !(r && r.uid === uid && r.status === 'pending'); });
    t.categoryChangeRequests.push(request);
    return { changed: true, action: 'requested', request: request };
}
function _resolveProfileCategoryCore(t, targetUid, approve, nowIso) {
    if (!t || !Array.isArray(t.categoryChangeRequests)) return { changed: false, action: 'missing' };
    var req = t.categoryChangeRequests.find(function(r) { return r && r.uid === targetUid && r.status === 'pending'; });
    if (!req) return { changed: false, action: 'missing' };
    var parts = _profileCategoryParts(t), me = _profileCategoryMember(parts, targetUid);
    if (approve && me) { _setProfileCategory(me, req.toCat, 'perfil_aprovado'); me.wasUncategorized = false; }
    req.status = approve ? 'approved' : 'rejected'; req.resolvedAt = nowIso;
    t.categoryChangeRequests = t.categoryChangeRequests.filter(function(r) { return r && r.status === 'pending'; });
    if (!Array.isArray(t.participants)) t.participants = parts;
    return { changed: true, action: approve ? 'approved' : 'rejected', request: req, participantFound: !!me };
}

window._requestCategoryChangeFromProfile = function(_profileLike, uid) {
    if (!uid || !window.AppStore || !Array.isArray(window.AppStore.tournaments) || !window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return 0;
    var ids = window.AppStore.tournaments.filter(function(t) {
        if (!t || (t.status || 'open') === 'finished') return false;
        return !!_profileCategoryMember(_profileCategoryParts(t), uid);
    }).map(function(t) { return String(t.id); });
    ids.forEach(function(tournamentId) {
        window.FirestoreDB._callFn('syncProfileTournamentCategory', { tournamentId: tournamentId }).then(function(result) {
            if (result && result.tournament && window._applyCFTournament) window._applyCFTournament(tournamentId, result.tournament);
        }).catch(function(e) { window._warn && window._warn('[Profile] sync cat change falhou', e); });
    });
    return ids.length;
};

function _resolveCategoryChange(tId, uid, approve) {
    if (!window.FirestoreDB || typeof window.FirestoreDB._callFn !== 'function') return;
    window.FirestoreDB._callFn('resolveProfileTournamentCategoryChange', { tournamentId: String(tId), participantUid: String(uid), approve: !!approve }).then(function(result) {
        if (result && result.tournament && window._applyCFTournament) window._applyCFTournament(tId, result.tournament);
        if (typeof showNotification === 'function' && result && result.action !== 'missing') showNotification(approve ? 'Categoria aprovada' : 'Mudança recusada', approve ? 'A alteração foi registrada.' : 'A categoria atual foi mantida.', approve ? 'success' : 'info');
        try { var cont=document.getElementById('view-container'); if (cont && window.location.hash.indexOf('#categorias/' + tId) === 0 && typeof window.renderCategoryManagerPage === 'function') window.renderCategoryManagerPage(cont, tId); } catch (_e) {}
    }).catch(function(e) { if (typeof showNotification === 'function') showNotification('Erro ao decidir categoria', (e && e.message) || 'Tente novamente.', 'error'); });
}
window._approveCategoryChange = function(tId, uid) { _resolveCategoryChange(tId, uid, true); };
window._rejectCategoryChange = function(tId, uid) { _resolveCategoryChange(tId, uid, false); };

// Banner HTML com os pedidos pendentes de mudança de categoria (pro organizador).
// Retorna '' quando não há pendências. Usado na tela de Categorias.
window._categoryRequestsBannerHtml = function(t) {
    if (!t || !Array.isArray(t.categoryChangeRequests)) return '';
    var pending = t.categoryChangeRequests.filter(function(r) { return r.status === 'pending'; });
    if (pending.length === 0) return '';
    var tid = String(t.id);
    var rows = pending.map(function(r) {
        var uidEsc = String(r.uid).replace(/'/g, "\\'");
        var fromLbl = r.fromCat ? window._displayCategoryName(r.fromCat) : 'sem categoria';
        var toLbl = window._displayCategoryName(r.toCat);
        return '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 0;border-top:1px solid rgba(245,158,11,0.25);">' +
            '<span style="flex:1;min-width:160px;font-size:0.85rem;color:var(--text-bright);">' +
            '<strong>' + window._safeHtml(r.playerName || 'Participante') + '</strong> · ' +
            window._safeHtml(fromLbl) + ' → <strong>' + window._safeHtml(toLbl) + '</strong></span>' +
            '<button onclick="window._approveCategoryChange(\'' + tid + '\',\'' + uidEsc + '\')" style="background:#10b981;color:#fff;border:none;padding:6px 12px;border-radius:8px;font-weight:700;font-size:0.78rem;cursor:pointer;">✅ Aprovar</button>' +
            '<button onclick="window._rejectCategoryChange(\'' + tid + '\',\'' + uidEsc + '\')" style="background:transparent;color:var(--sp-c-ef4444,#ef4444);border:1px solid rgba(239,68,68,0.5);padding:6px 12px;border-radius:8px;font-weight:700;font-size:0.78rem;cursor:pointer;">❌ Recusar</button>' +
            '</div>';
    }).join('');
    return '<div style="background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.4);border-radius:12px;padding:12px 14px;margin-bottom:1rem;">' +
        '<div style="font-weight:700;font-size:0.9rem;color:var(--sp-c-f59e0b,#f59e0b);margin-bottom:4px;">⏳ Mudanças de categoria por perfil — aprovação necessária (' + pending.length + ')</div>' +
        '<div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:4px;">Estes inscritos mudaram a habilidade no perfil. Aprovar move a categoria; recusar mantém a atual.</div>' +
        rows + '</div>';
};

// DESLIGADA em 31/jul/2026 a pedido do dono: "tira a tela de questionar o organizador
// quando ele atribui categoria ao usuário. voltaremos a isso depois, mas por ora isso
// não funciona e não ajuda."
//
// Era um alertDialog "categoria atribuída" com um botão "💬 Questionar Organizador" que
// só abria um mailto — o participante mandava e-mail e nada acontecia dentro do app.
// A função vira NO-OP SILENCIOSO: não abre tela e não grava nada. O registro em
// `t.categoryNotifications` continua sendo criado normalmente (é o histórico da
// atribuição) e fica INTACTO — ninguém é marcado como lido — pra quando o fluxo voltar
// de verdade (contestação dentro do app, não e-mail).
//
// ⚠️ Ao religar: as notificações antigas ainda estão não-lidas e apareceriam todas de
// uma vez. Filtrar por data (ou marcar as anteriores a esta versão como lidas) antes.
window._checkCategoryNotifications = function() { /* desligada — ver comentário acima */ };

function _normalizeTournamentCategories(t) {
    if (!t || typeof t !== 'object') return false;
    var snapshot = function() {
        return JSON.stringify({ combinedCategories: t.combinedCategories || [], skillCategories: t.skillCategories || [], genderCategories: t.genderCategories || [], participants: t.participants || [], mergeHistory: t.mergeHistory || [] });
    };
    var before = snapshot();
    _simplifySingletonCategories(t);
    _autoReconcileParticipantCategories(t);
    if (typeof window._purgeInvalidParticipantCategories === 'function') window._purgeInvalidParticipantCategories(t);
    return before !== snapshot();
}

function _autoAssignTournamentCategoriesCore(t) {
    var opts = { skipPersist: true, didMutate: false };
    var assigned = window._autoAssignCategories(String(t && t.id || ''), t, opts);
    return { changed: !!opts.didMutate, assigned: assigned };
}

window._categoryMutationsCore = { merge: _applyCategoryMerge, deleteEmpty: _applyDeleteEmptyCategory, unmerge: _applyCategoryUnmerge, unmergeInferred: _applyInferredCategoryUnmerge, normalize: _normalizeTournamentCategories, autoAssign: _autoAssignTournamentCategoriesCore, syncProfile: _syncProfileCategoryCore, resolveProfile: _resolveProfileCategoryCore };

})();
