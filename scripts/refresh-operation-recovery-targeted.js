#!/usr/bin/env node
'use strict';

// Publicação transacional apenas das duas recovery V2 defasadas. O wrapper
// scripts/deploy-operation-legacy-gate-v2.sh é o único ponto de entrada.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { checkRecovery } = require('./check-operation-recovery-row');
const { candidateDecision } = require('./check-served-operation-revision');
const core = require('./operation-recovery-targeted-core');

const root = path.join(__dirname, '..');
const project = 'scoreplace-app';
const manifestFile = path.join(root, '.claude/tmp/operation-regions-manifest-v2.json');
const gateFile = path.join(root, '.claude/tmp/operation-legacy-gate-manifest-v2.json');
const presenceWO = process.argv.includes('--presence-wo');
const stateFile = path.join(root, presenceWO ? '.claude/tmp/operation-recovery-presence-wo-state.json' : '.claude/tmp/operation-recovery-v2-refresh-state.json');
const candidateFile = path.join(root, '.claude/tmp/operation-legacy-gate-manifest-v2.recovery-candidate.json');
const lockFile = path.join(root, '.claude/tmp/operation-recovery-v2-refresh.lock');
const deploymentEnv = {
  GOOGLE_APPLICATION_CREDENTIALS: process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(process.env.HOME, '.config/scoreplace/deploy-sa.json'),
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const canonical = value => JSON.stringify((function sort(x) {
  if (Array.isArray(x)) return x.map(sort);
  if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).sort().map(k => [k, sort(x[k])]));
  return x;
})(value));
const run = (args, options = {}) => cp.execFileSync('gcloud', args, {
  cwd: root, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024, ...options,
});
const runShell = (args, options = {}, exec = cp.execFileSync) => exec('bash', args, {
  cwd: root, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024, ...options,
});
const json = args => JSON.parse(run(args));
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeAtomic = (file, value) => {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
};
const service = name => json(['run', 'services', 'describe', name, '--project', project, '--region', core.REGION, '--format=json']);
const iamPolicy = name => json(['run', 'services', 'get-iam-policy', name, '--project', project, '--region', core.REGION, '--format=json']);
const revision = (name, rev) => json(['run', 'revisions', 'describe', rev, '--project', project, '--region', core.REGION, '--format=json']);
const iamComparable = value => ({ bindings: (value.bindings || []).map(row => ({
  role: row.role, members: [...(row.members || [])].sort(), condition: row.condition || null,
})).sort((a, b) => `${a.role}:${canonical(a.condition)}`.localeCompare(`${b.role}:${canonical(b.condition)}`)) });
function snapshot(name, live, iam) {
  const servedRevision = core.servedRevision(live);
  if (!servedRevision) throw new Error(`serviço sem tráfego 100% em uma revisão nomeada: ${name}`);
  if (live.status?.latestReadyRevisionName !== servedRevision || live.status?.conditions?.find(x => x.type === 'Ready')?.status !== 'True')
    throw new Error(`serviço sem revisão pronta/servida única: ${name}`);
  const row = revision(name, servedRevision);
  return {
    name, region: core.REGION, servedRevision, image: row.spec?.containers?.[0]?.image,
    url: live.status?.url, env: core.envRows(row.spec?.template ? { spec: { template: row.spec.template } } : { spec: { template: { spec: row.spec } } }),
    serviceTemplate: live.spec?.template, iam: iamComparable(iam),
    capturedAt: new Date().toISOString(),
  };
}
function rowsForGate(gate) {
  const names = ['assignmatchcourt-run-recovery', 'applymatchresult-run-recovery', 'settournamentpresence-run-recovery', 'presencwo-run-recovery'];
  if (!Array.isArray(gate.normal) || gate.normal.length !== 6 || !Array.isArray(gate.recovery) || gate.recovery.length !== 4)
    throw new Error('manifesto privado da trava não contém seis callables e quatro recovery');
  return names.map(name => {
    const matches = gate.recovery.filter(row => row.name === name);
    if (matches.length !== 1) throw new Error(`linha de gate ausente/duplicada: ${name}`);
    return matches[0];
  });
}
function preflight(targets, gate, source, state = null, deps = {
  listFunctions: () => json(['functions', 'list', '--project', project, '--regions', 'us-central1', '--v2', '--format=json']),
  describe: service,
  iamPolicy,
}) {
  const gateRows = rowsForGate(gate);
  const functions = deps.listFunctions();
  for (const saved of gate.normal) {
    const name = String(saved.name).split('/').pop();
    const live = functions.find(row => String(row.name).split('/').pop() === name);
    if (!live || live.state !== 'ACTIVE' || live.buildConfig?.entryPoint !== name || live.updateTime !== saved.updateTime)
      throw new Error(`callable normal mudou desde o gate: ${name}`);
  }
  const current = new Map();
  for (const saved of gateRows) {
    const live = deps.describe(saved.name);
    const iam = deps.iamPolicy(saved.name);
    current.set(saved.name, { live, iam });
    if (live.status?.url !== saved.url || live.status?.conditions?.find(x => x.type === 'Ready')?.status !== 'True')
      throw new Error(`URL/estado Ready da recovery mudou sem recibo: ${saved.name}`);
    const target = targets.find(row => row.name === saved.name);
    if (target) {
      const snap = state?.services?.[saved.name];
      const liveImage = live.spec?.template?.spec?.containers?.[0]?.image;
      if (snap) {
        if (snap.image !== saved.image || snap.servedRevision !== saved.revision || snap.url !== saved.url ||
            live.status?.url !== snap.url || ![snap.image, target.image].includes(liveImage))
          throw new Error(`estado recovery não retoma com segurança: ${saved.name}`);
        if (liveImage === target.image) {
          core.assertPreserved({ spec: { template: snap.serviceTemplate }, status: { url: snap.url } },
            live, { bindings: snap.iam.bindings }, iamComparable(iam), target);
          const served = core.servedRevision(live);
          const candidate = live.status?.latestCreatedRevisionName;
          if (![snap.servedRevision, snap.newRevision || candidate].includes(served) ||
              (snap.newRevision && candidate !== snap.newRevision))
            throw new Error(`revisão servida recovery desconhecida: ${saved.name}`);
        } else if (core.servedRevision(live) !== snap.servedRevision) {
          throw new Error(`revision live mudou sem recibo: ${saved.name}`);
        }
      } else if (liveImage !== saved.image) {
        throw new Error(`imagem da recovery mudou sem recibo: ${saved.name}`);
      } else if (core.servedRevision(live) !== saved.revision) {
        throw new Error(`revision da recovery mudou sem recibo: ${saved.name}`);
      }
      const invoker = iamComparable(iam).bindings.some(row => row.role === 'roles/run.invoker' && row.members.includes('allUsers'));
      if (!invoker) throw new Error(`allUsers invoker ausente em ${saved.name}; não vou mudar IAM`);
    } else {
      checkRecovery(live, source, gate, saved.name, targetForRecovery(saved.name));
    }
  }
  return current;
}
function targetForRecovery(name) {
  return ({
    'assignmatchcourt-run-recovery': 'sp-op-court-v2',
    'applymatchresult-run-recovery': 'sp-op-score-v2',
    'settournamentpresence-run-recovery': 'sp-op-presence-v2',
    'presencwo-run-recovery': 'sp-op-presence-wo-v2',
  })[name];
}
function logsFor(serviceName, filterTail, freshness = '10m') {
  const filter = `resource.type="cloud_run_revision" AND resource.labels.service_name="${serviceName}" ${filterTail}`;
  const output = run(['logging', 'read', filter, '--project', project, '--freshness', freshness, '--limit', '20', '--format=json']);
  return JSON.parse(output || '[]');
}
async function metricRequestCount(serviceName, start, end) {
  // Lazy: unit tests and the Hosting archive resolve from the root node_modules;
  // the durable service-account package is needed only by the operational deploy.
  const { GoogleAuth } = require(require.resolve('google-auth-library', {
    paths: [path.join(root, 'functions'), root],
  }));
  const auth = new GoogleAuth({ keyFilename: deploymentEnv.GOOGLE_APPLICATION_CREDENTIALS,
    scopes: ['https://www.googleapis.com/auth/monitoring.read'] });
  const token = (await (await auth.getClient()).getAccessToken()).token;
  if (!token) throw new Error('token de leitura Monitoring ausente');
  const filter = `metric.type = "run.googleapis.com/request_count" AND resource.type = "cloud_run_revision" AND resource.labels.service_name = "${serviceName}"`;
  const url = new URL(`https://monitoring.googleapis.com/v3/projects/${project}/timeSeries`);
  url.searchParams.set('filter', filter);
  url.searchParams.set('interval.startTime', start);
  url.searchParams.set('interval.endTime', end);
  url.searchParams.set('view', 'FULL');
  url.searchParams.set('aggregation.alignmentPeriod', '60s');
  url.searchParams.set('aggregation.perSeriesAligner', 'ALIGN_SUM');
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  const body = await response.json();
  if (!response.ok) throw new Error(`Monitoring request_count falhou (HTTP ${response.status})`);
  return summarizeRequestSeries(body);
}
function summarizeRequestSeries(body) {
  if (!body || (body.timeSeries != null && !Array.isArray(body.timeSeries)))
    throw new Error('Monitoring request_count sem formato de séries reconhecido');
  const seriesRows = body.timeSeries || [];
  let total = 0, pointCount = 0;
  for (const series of seriesRows) for (const point of series.points || []) {
    pointCount++;
    const value = point.value?.int64Value ?? point.value?.doubleValue ?? 0;
    total += Number(value) || 0;
  }
  return { total, seriesCount: seriesRows.length, pointCount };
}
async function assertIdle(name, state) {
  const start = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const firstEnd = new Date().toISOString();
  const first = await metricRequestCount(name, start, firstEnd);
  const firstLogs = logsFor(name, 'AND logName="projects/scoreplace-app/logs/run.googleapis.com%2Frequests"', '10m');
  if (first.total > 0 || firstLogs.length) throw new Error(`tráfego recente em ${name}; aguardar janela sem requests`);
  // Cloud Monitoring omits a time series when no request sample exists. Treat
  // that as inconclusive, then require another successful logs read after a
  // longer ingestion window before allowing a traffic change.
  await wait(first.pointCount === 0 ? 300000 : 90000);
  const secondEnd = new Date().toISOString();
  const second = await metricRequestCount(name, start, secondEnd);
  const secondLogs = logsFor(name, 'AND logName="projects/scoreplace-app/logs/run.googleapis.com%2Frequests"', '10m');
  const check = { name, firstReadAt: firstEnd, secondReadAt: secondEnd, windowStart: start,
    firstRequestCount: first.total, secondRequestCount: second.total,
    firstMetricSeries: first.seriesCount, secondMetricSeries: second.seriesCount,
    firstMetricPoints: first.pointCount, secondMetricPoints: second.pointCount,
    firstRequestLogs: firstLogs.length, secondRequestLogs: secondLogs.length };
  state.idleChecks = [...(state.idleChecks || []).filter(row => row.name !== name), check];
  writeAtomic(stateFile, state);
  if (second.total > 0 || secondLogs.length) throw new Error(`request_count/logs mostram tráfego em ${name}; aguardar janela sem requests`);
}
function checkRevisionErrors(name, readyRevision, startedAt) {
  const filter = `resource.labels.revision_name="${readyRevision}" AND severity>=ERROR AND timestamp>="${startedAt}"`;
  const errors = logsFor(name, `AND ${filter}`, '30m');
  if (errors.length) throw new Error(`logs de erro na revisão nova de ${name}`);
}
function verifyRollback(name, snap, deps = { service, revision, iamPolicy }) {
  const live = deps.service(name);
  const activeRevision = deps.revision(name, snap.servedRevision);
  const iam = deps.iamPolicy(name);
  if (core.servedRevision(live) !== snap.servedRevision || live.status?.url !== snap.url ||
      activeRevision.spec?.containers?.[0]?.image !== snap.image ||
      !core.same(core.envRows({ spec: { template: { spec: activeRevision.spec } } }), snap.env) ||
      canonical(iamComparable(iam)) !== canonical(snap.iam)) throw new Error(`rollback incompleto: ${name}`);
}
function routeToRevision(name, rev) {
  // Cloud Run revisions are immutable. Rollback restores traffic to the captured
  // revision; the newer Ready revision remains available for an explicit resume.
  run(['run', 'services', 'update-traffic', name, '--project', project, '--region', core.REGION,
    '--to-revisions', `${rev}=100`, '--quiet']);
}
function verifyNew(target, snap, live, candidateName) {
  const iam = iamPolicy(target.name);
  core.assertPreserved({ ...snap.serviceTemplate && { spec: { template: snap.serviceTemplate } }, status: { url: snap.url } },
    live, { bindings: snap.iam.bindings }, iamComparable(iam), target);
  if (live.spec?.template?.spec?.containers?.[0]?.image !== target.image) throw new Error(`imagem nova divergente: ${target.name}`);
  const ready = revision(target.name, candidateName);
  candidateDecision(live, ready, { previousRevision: snap.servedRevision, revision: candidateName,
    sourceDigest: target.sourceDigest, region: core.REGION, image: target.image, url: snap.url });
  const revisionEnv = core.envRows({ spec: { template: { spec: ready.spec } } });
  if (!core.same(revisionEnv, core.replaceEnv(snap.env, {
    SP_SOURCE_DIGEST: target.sourceDigest, SP_OPERATION_REGION: core.REGION,
  }))) throw new Error(`ambiente da revisão Ready diverge: ${target.name}`);
  const invoker = iamComparable(iam).bindings.some(row => row.role === 'roles/run.invoker' && row.members.includes('allUsers'));
  if (!invoker) throw new Error(`allUsers invoker ausente em ${target.name}; não vou mudar IAM`);
  const startedAt = new Date(Date.now() - 3 * 60 * 1000).toISOString();
  checkRevisionErrors(target.name, candidateName, startedAt);
}
function acquireLock(file = lockFile) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let fd;
  try { fd = fs.openSync(file, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(`publicador já está em execução (lock ${file}); confirme o processo antes de remover um lock abandonado`);
    throw error;
  }
  fs.writeSync(fd, `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`);
  return () => { try { fs.closeSync(fd); } catch {} try { fs.unlinkSync(file); } catch {} };
}
async function main() {
  if (process.argv[2] !== '--deploy') throw new Error('uso: node scripts/refresh-operation-recovery-targeted.js --deploy');
  const source = readJson(manifestFile);
  const gate = readJson(gateFile);
  const targets = core.targetRows(source, gate, presenceWO
    ? [{ name:'presencwo-run-recovery', regional:'sp-op-presence-wo-v2' }] : core.TARGETS);
  let priorState = fs.existsSync(stateFile) ? readJson(stateFile) : null;
  if (priorState?.promoted && presenceWO && !core.promotedTargetsMatch(priorState, targets, gate)) {
    // Preserva o recibo anterior antes de iniciar outro corte.
    const archive = stateFile + ".previous-" + Date.now();
    fs.renameSync(stateFile, archive);
    priorState = null;
  }
  if (priorState?.promoted) {
    runShell(['scripts/deploy-operation-legacy-gate-v2.sh', '--check-live']);
    console.log('✓ recovery direcionadas já promovidas e validadas');
    return;
  }
  // Se houve queda depois do rename atômico do gate, o estado ainda pode estar
  // em readyToPromote. O gate live é a fonte de verdade para concluir o recibo.
  if (priorState?.readyToPromote && targets.every(t => {
    const row = gate.recovery.find(x => x.name === t.name);
    const snap = priorState.services?.[t.name];
    return row?.image === t.image && row.revision === snap?.newRevision && row.url === snap?.url;
  })) {
    runShell(['scripts/deploy-operation-legacy-gate-v2.sh', '--check-live']);
    priorState.promoted = true; priorState.readyToPromote = false; writeAtomic(stateFile, priorState);
    console.log('✓ promoção retomada pelo gate live');
    return;
  }
  runShell(['scripts/deploy-operation-regions.sh', '--check-v2-live']);
  const current = preflight(targets, gate, source, priorState);
  let state = priorState;
  if (fs.existsSync(stateFile)) {
    state = priorState;
    if (state.gateStartedAt !== gate.startedAt || state.targets?.length !== targets.length ||
        targets.some(row => !state.targets.includes(row.name))) throw new Error('estado de retomada pertence a outro gate/escopo');
  } else {
    state = { schema: 1, startedAt: new Date().toISOString(), gateStartedAt: gate.startedAt,
      targets: targets.map(row => row.name), promoted: false, idleChecks: [], services: {} };
    for (const target of targets) {
      const pair = current.get(target.name);
      const snap = snapshot(target.name, pair.live, pair.iam);
      if (snap.image !== target.old.image || snap.servedRevision !== target.old.revision)
        throw new Error(`snapshot não coincide com gate privado: ${target.name}`);
      state.services[target.name] = { ...snap, targetImage:target.image, targetDigest:target.sourceDigest, status: 'captured' };
    }
    writeAtomic(stateFile, state);
  }
  const ops = {
    assertIdle,
    describe: async name => service(name),
    deploy: async target => {
      run(['run', 'deploy', target.name, '--project', project, '--region', core.REGION,
        '--image', target.image, '--update-env-vars', `SP_SOURCE_DIGEST=${target.sourceDigest},SP_OPERATION_REGION=${core.REGION}`, '--quiet']);
    },
    routeToRevision: async (name, rev) => routeToRevision(name, rev),
    verifyNew: async (target, snap, live, candidateName) => verifyNew(target, snap, live, candidateName),
    verifyRollback: async (name, snap) => verifyRollback(name, snap),
    saveState: async value => writeAtomic(stateFile, value),
    checkCandidate: async value => {
      const candidate = structuredClone(gate);
      for (const target of targets) {
        const live = service(target.name);
        if (live.spec?.template?.spec?.containers?.[0]?.image !== target.image) throw new Error(`candidate imagem divergente: ${target.name}`);
        const row = candidate.recovery.find(item => item.name === target.name);
        row.image = live.spec.template.spec.containers[0].image;
        const candidateName = live.status?.latestCreatedRevisionName;
        const candidateRevision = revision(target.name, candidateName);
        candidateDecision(live, candidateRevision, { previousRevision: value.services[target.name].servedRevision,
          sourceDigest: target.sourceDigest, region: core.REGION, image: target.image, url: value.services[target.name].url });
        if (core.servedRevision(live) !== candidateName) throw new Error(`candidata não está servida: ${target.name}`);
        row.revision = candidateName;
        row.url = live.status.url;
        checkRecovery(live, source, { ...candidate, recovery: candidate.recovery }, target.name, target.regional);
      }
      writeAtomic(candidateFile, candidate);
      runShell(['scripts/deploy-operation-legacy-gate-v2.sh', '--check-live'], { env: { ...process.env, SP_GATE_MANIFEST: candidateFile } });
      value.candidate = candidateFile;
    },
    promote: async value => {
      if (!value.candidate || value.candidate !== candidateFile || !fs.existsSync(candidateFile)) throw new Error('candidate não foi validado');
      fs.renameSync(candidateFile, gateFile);
    },
  };
  try {
    await core.applyPair(targets, state, ops);
    console.log('✓ recovery direcionadas alinhadas; gate V2 validado');
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  let release;
  try { release = acquireLock(); }
  catch (error) { console.error(`✗ ${error.message}`); process.exitCode = 1; }
  if (release) main().catch(error => { console.error(`✗ ${error.message}`); process.exitCode = 1; }).finally(release);
}
module.exports = { snapshot, preflight, assertIdle, metricRequestCount, summarizeRequestSeries, verifyNew, verifyRollback, acquireLock, runShell };
