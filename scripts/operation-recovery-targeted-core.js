'use strict';

const TARGETS = Object.freeze([
  Object.freeze({ name: 'assignmatchcourt-run-recovery', regional: 'sp-op-court-v2' }),
  Object.freeze({ name: 'applymatchresult-run-recovery', regional: 'sp-op-score-v2' }),
]);
const REGION = 'us-east1';
const ENV_KEYS = Object.freeze(['SP_SOURCE_DIGEST', 'SP_OPERATION_REGION']);

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
  return value;
}
function same(a, b) { return JSON.stringify(stable(a)) === JSON.stringify(stable(b)); }
function promotedTargetsMatch(state, targets, gate) {
  return !!state?.promoted && targets.every(target => {
    const snap = state.services?.[target.name];
    const saved = gate.recovery?.find(row => row.name === target.name);
    return snap?.targetImage === target.image && snap?.targetDigest === target.sourceDigest &&
      saved?.image === target.image && saved?.revision === snap.newRevision;
  }) && state.targets?.length === targets.length;
}
function targetRows(sourceRows, gate, targets = TARGETS) {
  if (!Array.isArray(sourceRows) || sourceRows.length !== 18 || !Array.isArray(gate?.recovery) || gate.recovery.length !== 4)
    throw new Error('manifestos regionais/gate incompletos');
  return targets.map(({ name, regional }) => {
    const source = sourceRows.filter(row => row.name === regional && row.region === REGION);
    const previous = gate.recovery.filter(row => row.name === name);
    if (source.length !== 1 || previous.length !== 1) throw new Error(`linha ausente/duplicada: ${name}`);
    const row = source[0];
    if (!row.image?.includes('@sha256:') || !/^[a-f0-9]{64}$/.test(String(row.sourceDigest || '')))
      throw new Error(`digest regional não imutável: ${regional}`);
    return { name, regional, image: row.image, sourceDigest: row.sourceDigest, old: previous[0] };
  });
}
function envRows(service) {
  const rows = service?.spec?.template?.spec?.containers?.[0]?.env || [];
  return rows.map(row => stable(row)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
function replaceEnv(env, values) {
  const byName = new Map(env.map(row => [row.name, row]));
  for (const key of ENV_KEYS) byName.set(key, { name: key, value: values[key] });
  return [...byName.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
function templateSpec(service) {
  const spec = structuredClone(service?.spec || {});
  // Traffic is a routing decision, not a container/service template setting.
  // Cloud Run may materialize spec.traffic after update-traffic; revision and
  // 100% serving checks are enforced separately by assertReady.
  delete spec.traffic;
  const template = spec.template || {};
  for (const container of template.spec?.containers || []) {
    delete container.image;
    container.env = (container.env || []).filter(row => !ENV_KEYS.includes(row.name)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }
  const annotations = template.metadata?.annotations || {};
  if (template.metadata) template.metadata.annotations = Object.fromEntries(Object.entries(annotations).filter(([key]) =>
    !key.startsWith('client.') && !key.startsWith('run.googleapis.com/client-')));
  const labels = template.metadata?.labels || {};
  if (template.metadata) template.metadata.labels = Object.fromEntries(Object.entries(labels).filter(([key]) =>
    !key.startsWith('client.') && !key.startsWith('run.googleapis.com/client-')));
  return stable(spec);
}
function templateAnnotations(service) {
  const annotations = service?.spec?.template?.metadata?.annotations || {};
  return stable({
    annotations: Object.fromEntries(Object.entries(annotations).filter(([key]) =>
      !key.startsWith('client.') && !key.startsWith('run.googleapis.com/client-'))),
    labels: Object.fromEntries(Object.entries(service?.spec?.template?.metadata?.labels || {}).filter(([key]) =>
      !key.startsWith('client.') && !key.startsWith('run.googleapis.com/client-'))),
  });
}
function servedRevision(service) {
  const traffic = service?.status?.traffic || [];
  const full = traffic.filter(row => Number(row.percent) === 100);
  if (full.length !== 1) return null;
  return full[0].revisionName || null;
}
function assertReady(service, expectedRevision) {
  if (service?.status?.conditions?.find(row => row.type === 'Ready')?.status !== 'True' ||
      !expectedRevision || servedRevision(service) !== expectedRevision ||
      !service?.status?.url) throw new Error(`revisão não está Ready/100%: ${service?.metadata?.name || 'serviço'}`);
}
function assertPreserved(before, after, previousIam, currentIam, expected) {
  if (before.status?.url !== after.status?.url) throw new Error('URL do serviço mudou');
  if (!same(templateSpec(before), templateSpec(after))) throw new Error('configuração do container/serviço mudou fora do escopo');
  if (!same(templateAnnotations(before), templateAnnotations(after))) throw new Error('annotations da revisão/escala mudaram fora do escopo');
  const expectedEnv = replaceEnv(envRows(before), {
    SP_SOURCE_DIGEST: expected.sourceDigest,
    SP_OPERATION_REGION: REGION,
  });
  if (!same(envRows(after), expectedEnv)) throw new Error('ambiente mudou fora das duas variáveis previstas');
  if (!same(previousIam?.bindings || [], currentIam?.bindings || [])) throw new Error('política IAM mudou');
}
function assertOldState(service, snapshot) {
  if (servedRevision(service) !== snapshot.servedRevision || service.status?.url !== snapshot.url ||
      service.spec?.template?.spec?.containers?.[0]?.image !== snapshot.image ||
      !same(envRows(service), snapshot.env)) throw new Error(`rollback não restaurou o serviço ${snapshot.name}`);
}
async function rollbackPair(targets, state, ops) {
  const errors = [];
  for (const target of [...targets].reverse()) {
    const snapshot = state.services[target.name];
    if (!snapshot) continue;
    try {
      await ops.routeToRevision(target.name, snapshot.servedRevision);
      await ops.verifyRollback(target.name, snapshot);
      state.services[target.name].rollback = 'confirmed';
      await ops.saveState(state);
    } catch (error) {
      state.services[target.name].rollback = `failed: ${error.message}`;
      let saveError = '';
      try { await ops.saveState(state); } catch (failure) { saveError = `; estado do rollback não persistido: ${failure.message}`; }
      errors.push(`${target.name}: ${error.message}${saveError}`);
    }
  }
  if (errors.length) throw new Error(`rollback incompleto: ${errors.join('; ')}`);
}
async function applyPair(targets, state, ops) {
  const touched = [];
  const markTouched = target => { if (!touched.some(row => row.name === target.name)) touched.push(target); };
  let gatePromoted = false;
  try {
    for (const target of targets) {
      await ops.assertIdle(target.name, state);
      const before = await ops.describe(target.name);
      const snap = state.services[target.name];
      if (before.spec?.template?.spec?.containers?.[0]?.image === target.image &&
          same(envRows(before), replaceEnv(snap.env, { SP_SOURCE_DIGEST: target.sourceDigest, SP_OPERATION_REGION: REGION }))) {
        markTouched(target);
        const candidate = before.status?.latestCreatedRevisionName;
        if (!candidate || candidate === snap.servedRevision || (snap.newRevision && snap.newRevision !== candidate))
          throw new Error(`revisão candidata não corresponde ao recibo em ${target.name}`);
        if (servedRevision(before) !== candidate) {
          await ops.routeToRevision(target.name, candidate);
        }
        const current = await ops.describe(target.name);
        assertReady(current, candidate);
        await ops.verifyNew(target, snap, current, candidate);
        state.services[target.name].newRevision = candidate;
        state.services[target.name].status = 'ready';
        await ops.saveState(state);
        continue;
      }
      if (before.spec?.template?.spec?.containers?.[0]?.image !== snap.image &&
          before.spec?.template?.spec?.containers?.[0]?.image !== target.image)
        throw new Error(`imagem inesperada em ${target.name}; estado não retoma automaticamente`);
      if (before.spec?.template?.spec?.containers?.[0]?.image === target.image) {
        const latest = before.status?.latestCreatedRevisionName;
        if (!latest || latest === snap.servedRevision || (snap.newRevision && snap.newRevision !== latest))
          throw new Error(`revisão candidata ausente/divergente em ${target.name}`);
        markTouched(target);
        if (servedRevision(before) !== latest) await ops.routeToRevision(target.name, latest);
        const routed = await ops.describe(target.name);
        assertReady(routed, latest);
        await ops.verifyNew(target, snap, routed, latest);
        state.services[target.name].newRevision = latest;
        state.services[target.name].status = 'ready';
        await ops.saveState(state);
        continue;
      }
      if (servedRevision(before) !== snap.servedRevision ||
          (snap.newRevision && before.status?.latestCreatedRevisionName !== snap.newRevision))
        throw new Error(`revision live mudou sem recibo em ${target.name}`);
      markTouched(target);
      await ops.deploy(target);
      const after = await ops.describe(target.name);
      const revision = after.status?.latestCreatedRevisionName;
      if (!revision || revision === snap.servedRevision) throw new Error(`revisão candidata ausente em ${target.name}`);
      // A service can keep traffic pinned to its previous named revision after
      // deploy. Validate the immutable candidate while it is still off-traffic,
      // then explicitly route it and confirm the effective 100% split.
      await ops.verifyNew(target, snap, after, revision);
      if (servedRevision(after) !== revision) await ops.routeToRevision(target.name, revision);
      const routed = await ops.describe(target.name);
      assertReady(routed, revision);
      await ops.verifyNew(target, snap, routed, revision);
      state.services[target.name].newRevision = revision;
      state.services[target.name].status = 'ready';
      await ops.saveState(state);
    }
    await ops.checkCandidate(state);
    state.readyToPromote = true;
    await ops.saveState(state);
    await ops.promote(state);
    gatePromoted = true;
    state.promoted = true;
    state.readyToPromote = false;
    await ops.saveState(state);
  } catch (error) {
    state.failure = error.message;
    let saveFailure = '';
    try { await ops.saveState(state); } catch (saveError) { saveFailure = `; não foi possível salvar estado: ${saveError.message}`; }
    // Once the private gate has been atomically replaced, traffic must stay on
    // the candidate revisions. A receipt-write failure is resumable from the
    // gate itself; rolling traffic back here would invalidate the promoted gate.
    if (gatePromoted) throw new Error(`${error.message}${saveFailure}; gate promovido, retomar pela validação do gate sem rollback`);
    try { await rollbackPair(touched, state, ops); }
    catch (rollbackError) { throw new Error(`${error.message}${saveFailure}; ${rollbackError.message}`); }
    if (saveFailure) throw new Error(`${error.message}${saveFailure}`);
    throw error;
  }
}

module.exports = { promotedTargetsMatch, TARGETS, REGION, ENV_KEYS, same, targetRows, envRows, replaceEnv, servedRevision,
  assertReady, assertPreserved, assertOldState, rollbackPair, applyPair };
