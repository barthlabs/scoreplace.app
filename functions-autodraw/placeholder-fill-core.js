'use strict';

function fail(message) { throw new Error(message); }
function positive(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  if (number === 0) return null;
  if (!Number.isSafeInteger(number) || number <= 0) fail('A capacidade deve ser um número inteiro maior que zero.');
  return number;
}
function identities(entry) {
  if (!entry || typeof entry !== 'object') fail('Elenco confirmado sem identidade estável.');
  if (Array.isArray(entry.participants) && entry.participants.length) return entry.participants.flatMap(identities);
  const slots = [
    [entry.p1Uid, entry.p1ManualId], [entry.p2Uid, entry.p2ManualId]
  ];
  if (slots.some(([uid, manual]) => uid || manual)) return slots.filter(([uid, manual]) => uid || manual).map(([uid, manual]) => {
    if (uid && manual) fail('Vaga com duas identidades incompatíveis.');
    return uid ? 'uid:' + String(uid) : 'manual:' + String(manual);
  });
  if (entry.uid && entry.manualParticipantId) fail('Vaga com duas identidades incompatíveis.');
  if (entry.uid) return ['uid:' + String(entry.uid)];
  if (entry.manualParticipantId) return ['manual:' + String(entry.manualParticipantId)];
  fail('Elenco confirmado sem identidade estável.');
}
function isSingleCategorySuper8(t) {
  const templateId = t && t.creationTemplate && t.creationTemplate.version === 1 && t.creationTemplate.id;
  if (['super8_individual','super8_doubles','super8_individual_elimination','super8_doubles_elimination'].includes(templateId)) return true;
  // Torneios Super 8 criados antes da marca versionada de template não carregam
  // creationTemplate, mas preservam a intenção esportiva canônica em fmt2.
  if (t && t.fmt2 && t.fmt2.parceria === 'super_eight') return true;
  // Alguns documentos estruturais persistem o formato no topo, sem creationTemplate
  // ou fmt2. Só tratar como categoria única quando há exatamente uma definição íntegra;
  // `superEight` isolado também aparece em formatos customizados multicategoria.
  const validDefinitions = t && Array.isArray(t.categoryDefinitions)
    ? t.categoryDefinitions.filter(def => def && String(def.id || '').trim() && String(def.label || '').trim()) : [];
  return !!(t && t.superEight === true && t.superEightDrawMode === 'single' && validDefinitions.length === 1);
}
function resolveEntryCategory(t, entry, definitions, labels) {
  const storedId = String(entry && entry.categoryId || '').trim();
  const label = String(entry && entry.category || '').trim();
  const labelId = labels.get(label) || '';
  const singleCategoryTemplate = isSingleCategorySuper8(t) && definitions.size === 1
    ? definitions.keys().next().value : '';
  const storedIdKnown = !!(storedId && definitions.has(storedId));
  // Em formatos gerais o ID estável é soberano, mesmo se o rótulo copiado
  // ficou antigo após renomear a categoria. Só o Super 8 de categoria única
  // precisa bloquear rótulo conflitante para não remapear pessoa errada.
  const explicitLabelConflict = !!(isSingleCategorySuper8(t) && label &&
    (!labelId || (storedIdKnown && storedId !== labelId)));
  const orphanId = !!(storedId && !storedIdKnown);
  const invalid = explicitLabelConflict || (orphanId && !singleCategoryTemplate);
  const categoryId = invalid ? '' : (storedIdKnown ? storedId : '') || labelId || singleCategoryTemplate || '';
  return { categoryId, invalid:invalid || !!(orphanId && !categoryId) };
}
function countInvalidCategories(t) {
  const entries = (Array.isArray(t && t.participants) ? t.participants : []).concat(
    Array.isArray(t && t.placeholderReservations) ? t.placeholderReservations.filter(item => item && item.isPlaceholder === true) : []);
  const definitions = new Map((Array.isArray(t && t.categoryDefinitions) ? t.categoryDefinitions : [])
    .filter(def => def && def.id && def.label).map(def => [String(def.id), String(def.label)]));
  const labels = new Map([...definitions].map(([id,label]) => [label,id]));
  return entries.reduce((count, entry) => count + (resolveEntryCategory(t, entry, definitions, labels).invalid ? 1 : 0), 0);
}
function countConfirmed(t) {
  const entries = (Array.isArray(t.participants) ? t.participants : []).concat(
    Array.isArray(t.placeholderReservations) ? t.placeholderReservations.filter(item => item && item.isPlaceholder === true) : []);
  const seen = new Map();
  const definitions = new Map((Array.isArray(t.categoryDefinitions) ? t.categoryDefinitions : [])
    .filter(def => def && def.id && def.label).map(def => [String(def.id), String(def.label)]));
  const labels = new Map([...definitions].map(([id,label]) => [label,id]));
  let invalidCategories = 0;
  entries.forEach(entry => {
    const resolved = resolveEntryCategory(t, entry, definitions, labels);
    const categoryId = resolved.categoryId;
    if (resolved.invalid) invalidCategories++;
    identities(entry).forEach(id => {
      if (seen.has(id) && seen.get(id) && categoryId && seen.get(id) !== categoryId)
        fail('A mesma pessoa aparece em duas categorias no elenco.');
      seen.set(id, seen.get(id) || categoryId);
    });
  });
  return { total:seen.size, invalidCategories, byCategory:[...seen.values()].reduce((map,id) => {
    if (id) map[id] = (map[id] || 0) + 1;
    return map;
  }, Object.create(null)), unassigned:[...seen.values()].filter(id => !id).length };
}
function planFill(t) {
  const occupied = countConfirmed(t);
  const totalLimit = positive(t.maxParticipants);
  const definitions = (Array.isArray(t.categoryDefinitions) ? t.categoryDefinitions : [])
    .filter(def => def && def.id && def.label).map(def => ({ id:String(def.id), label:String(def.label) }));
  if (new Set(definitions.map(def => def.id)).size !== definitions.length ||
      new Set(definitions.map(def => def.label)).size !== definitions.length)
    fail('Definições de categoria ambíguas.');
  const overrides = t.maxParticipantsByCategory && typeof t.maxParticipantsByCategory === 'object' && !Array.isArray(t.maxParticipantsByCategory)
    ? t.maxParticipantsByCategory : {};
  const common = positive(t.maxParticipantsPerCategory);
  const singleWithoutDefinitions = isSingleCategorySuper8(t) && definitions.length === 0;
  const categoryMode = !singleWithoutDefinitions && (common != null || Object.keys(overrides).length > 0);
  if (!categoryMode && totalLimit == null) fail('Defina a quantidade de vagas do torneio antes de preenchê-las.');
  if (categoryMode && !definitions.length) fail('Defina as categorias antes de preencher as vagas.');
  if (isSingleCategorySuper8(t) && definitions.length > 1)
    fail('O template Super 8 exige uma categoria única.');
  // Um ID órfão só pode ser tolerado quando o torneio não tem definição de
  // categoria alguma e a operação usa exclusivamente a capacidade total. Com
  // categorias existentes, aceitar o preenchimento aqui esconderia um vínculo
  // inválido em qualquer formato (inclusive torneios sem limite por categoria).
  if (definitions.length && occupied.invalidCategories) fail('Há uma vaga vinculada a categoria inexistente.');
  const knownLabels = new Set(definitions.map(def => def.label));
  if (!singleWithoutDefinitions && Object.keys(overrides).some(label => !knownLabels.has(label))) fail('Há capacidade para uma categoria que não existe mais.');
  if (categoryMode && occupied.unassigned) fail('Existem vagas reservadas sem categoria. Atribua a categoria delas na Análise de inscritos antes de preencher as vagas restantes.');
  const capacities = categoryMode ? definitions.map(def => ({
    ...def, limit:positive(Object.prototype.hasOwnProperty.call(overrides,def.label) ? overrides[def.label] : common)
  })) : [];
  if (categoryMode && capacities.some(item => item.limit == null)) fail('Defina as vagas de todas as categorias antes de preenchê-las.');
  if (categoryMode && totalLimit != null && capacities.reduce((sum,item) => sum + item.limit, 0) > totalLimit)
    fail('A soma das vagas por categoria ultrapassa a capacidade total do torneio.');
  const allocations = [];
  let remaining = 0;
  if (categoryMode) {
    for (const item of capacities) {
      const gap = Math.max(0, item.limit - (occupied.byCategory[item.id] || 0));
      remaining += gap;
      for (let i=0; i<gap && allocations.length<200; i++) allocations.push(item.id);
    }
  } else {
    remaining = Math.max(0, totalLimit - occupied.total);
    for (let i=0; i<remaining && allocations.length<200; i++) allocations.push(null);
  }
  return { allocations, remaining:remaining-allocations.length, occupied:occupied.total };
}

module.exports = { planFill, countConfirmed, countInvalidCategories, isSingleCategorySuper8 };
