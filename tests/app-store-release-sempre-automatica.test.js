'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { generateKeyPairSync } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const fixture = process.env.SP_ASC_RELEASE_TEST_FIXTURE;
const versionRow = (version, releaseType, appStoreState = 'PREPARE_FOR_SUBMISSION') => ({
  id: `version-${version}`,
  attributes: { versionString: version, releaseType, appStoreState },
});

if (fixture) {
  const { bundle, version, listed, patchMode, rereadMode } = JSON.parse(fixture);
  let row = listed.find((item) => item.attributes.versionString === version);
  let note;
  global.fetch = async (url, { method, body }) => {
    const route = new URL(url).pathname.slice(3);
    const data = body && JSON.parse(body).data;
    console.log('ASC_FIXTURE_CALL ' + JSON.stringify([method, route, data?.attributes?.releaseType]));
    let reply;
    if (route === '/apps') {
      reply = { data: [{ id: 'app', attributes: { name: 'Fixture', bundleId: bundle } }] };
    } else if (route === '/apps/app/appStoreVersions') {
      reply = { data: listed };
    } else if (route === '/builds') {
      reply = {
        data: [{ id: 'build', attributes: { version: '402', processingState: 'VALID' },
          relationships: { preReleaseVersion: { data: { id: 'prerelease' } } } }],
        included: [{ type: 'preReleaseVersions', id: 'prerelease', attributes: { version } }],
      };
    } else if (method === 'POST' && route === '/appStoreVersions') {
      row = versionRow(version, data.attributes.releaseType);
      reply = { data: row };
    } else if (method === 'PATCH' && route === '/appStoreVersions/version-' + version) {
      row = versionRow(version, patchMode || data.attributes.releaseType);
      reply = { data: row };
    } else if (route.endsWith('/appStoreVersionLocalizations')) {
      reply = { data: [{ id: 'pt', attributes: { locale: 'pt-BR' } }] };
    } else if (route === '/appStoreVersionLocalizations/pt') {
      if (data) note = data.attributes.whatsNew;
      reply = { data: { attributes: { whatsNew: note } } };
    } else if (route.endsWith('/relationships/build')) {
      reply = {};
    } else if (route === '/appStoreVersions/version-' + version) {
      reply = { data: { ...row, attributes: { ...row.attributes,
        releaseType: rereadMode || row.attributes.releaseType },
        relationships: { build: { data: { id: 'build' } } } } };
    } else if (['/reviewSubmissions', '/reviewSubmissionItems', '/reviewSubmissions/review',
      '/appStoreVersionReleaseRequests'].includes(route)) {
      reply = { data: { id: 'review' } };
    } else {
      throw new Error('Rota não prevista na fixture: ' + route);
    }
    return { ok: true, text: async () => JSON.stringify(reply) };
  };
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scoreplace-asc-test-'));
  try {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const key = path.join(dir, 'fixture.p8');
    fs.writeFileSync(key, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    const script = path.resolve(__dirname, '../scripts/asc.js');

    function cli(args, { bundle = 'app.scoreplace', version = '3.0.0', listed = [],
      patchMode, rereadMode } = {}) {
      const { status, stdout, stderr, error } = spawnSync(process.execPath,
        ['--require', __filename, script, ...args], {
          encoding: 'utf8',
          env: { ...process.env, ASC_KEY_PATH: key, ASC_BUNDLE_ID: bundle,
            SP_ASC_RELEASE_TEST_FIXTURE: JSON.stringify({ bundle, version, listed, patchMode, rereadMode }) },
        });
      if (error) throw error;
      const calls = stdout.split('\n').filter((line) => line.startsWith('ASC_FIXTURE_CALL '))
        .map((line) => JSON.parse(line.slice('ASC_FIXTURE_CALL '.length)));
      return { status, output: stdout + stderr, writes: calls.filter(([verb]) => verb !== 'GET') };
    }

    const manual = versionRow('3.0.0', 'MANUAL');
    const automatic = versionRow('3.0.0', 'AFTER_APPROVAL');
    const patch = ['PATCH', '/appStoreVersions/version-3.0.0', 'AFTER_APPROVAL'];
    const apply = ['submeter', '3.0.0', '--build', '402', '--apply'];
    const sentForReview = ({ writes }) => writes.some(([method, route]) =>
      method === 'POST' && route === '/reviewSubmissions');

    const created = cli(apply);
    assert.equal(created.status, 0, created.output);
    assert.deepEqual(created.writes[0], ['POST', '/appStoreVersions', 'AFTER_APPROVAL']);
    assert.ok(sentForReview(created));

    const corrected = cli(apply, { listed: [manual] });
    assert.equal(corrected.status, 0, corrected.output);
    assert.deepEqual(corrected.writes[0], patch);
    assert.ok(sentForReview(corrected));

    const preserved = cli(apply, { listed: [automatic] });
    assert.equal(preserved.status, 0, preserved.output);
    assert.ok(preserved.writes.every(([, route]) => route !== '/appStoreVersions/version-3.0.0'));
    assert.deepEqual(cli(['auto', '--apply'], { listed: [automatic] }).writes, []);
    assert.deepEqual(cli(['auto', '--apply'], { listed: [manual] }).writes, [patch]);
    assert.equal(cli(['checar-auto'], { listed: [automatic] }).status, 0);
    assert.equal(cli(['checar-auto'], { listed: [manual] }).status, 1);
    const dryRun = cli(apply.slice(0, -1), { listed: [manual] });
    assert.equal(dryRun.status, 0, dryRun.output);
    assert.deepEqual(dryRun.writes, []);
    assert.deepEqual(cli(['auto', '--apply'], {
      version: '2.8.68', listed: [versionRow('2.8.68', 'MANUAL')],
    }).writes, [['PATCH', '/appStoreVersions/version-2.8.68', 'AFTER_APPROVAL']]);

    const patchRejected = cli(apply, { listed: [manual], patchMode: 'MANUAL' });
    assert.equal(patchRejected.status, 1);
    assert.deepEqual(patchRejected.writes, [patch]);
    assert.match(patchRejected.output, /não confirmou AFTER_APPROVAL/);
    const rereadRejected = cli(apply, { listed: [automatic], rereadMode: 'MANUAL' });
    assert.equal(rereadRejected.status, 1);
    assert.ok(rereadRejected.writes.every(([, route]) => !route.startsWith('/reviewSubmissions')));
    assert.match(rereadRejected.output, /modo AFTER_APPROVAL antes da revisão/);

    const prior = cli(['submeter', '2.8.68', '--build', '402', '--apply'], { version: '2.8.68' });
    assert.equal(prior.status, 0, prior.output);
    assert.deepEqual(prior.writes[0], ['POST', '/appStoreVersions', 'AFTER_APPROVAL']);
    const otherBundle = cli(apply, { bundle: 'app.fixture' });
    assert.equal(otherBundle.status, 0, otherBundle.output);
    assert.deepEqual(otherBundle.writes[0], ['POST', '/appStoreVersions', 'AFTER_APPROVAL']);

    for (const state of ['WAITING_FOR_REVIEW', 'IN_REVIEW']) {
      const inReview = versionRow('3.0.0', 'MANUAL', state);
      const resubmitted = cli(apply, { listed: [inReview] });
      assert.equal(resubmitted.status, 1);
      assert.match(resubmitted.output, new RegExp(state));
      assert.deepEqual(resubmitted.writes, []);
      assert.deepEqual(cli(['auto', '--apply'], { listed: [inReview] }).writes, []);
    }

    const pending = versionRow('3.0.0', 'MANUAL', 'PENDING_DEVELOPER_RELEASE');
    const resubmittedPending = cli(apply, { listed: [pending] });
    assert.equal(resubmittedPending.status, 1);
    assert.match(resubmittedPending.output, /já aprovada/);
    assert.deepEqual(resubmittedPending.writes, []);
    const correctedPending = cli(['auto', '--apply'], { listed: [pending] });
    assert.equal(correctedPending.status, 0);
    assert.deepEqual(correctedPending.writes, []);
    assert.deepEqual(cli(['liberar', '3.0.0'], { listed: [pending] }).writes, []);
    const released = cli(['liberar', '3.0.0', '--apply'], { listed: [pending] });
    assert.equal(released.status, 0, released.output);
    assert.deepEqual(released.writes, [['POST', '/appStoreVersionReleaseRequests', null]]);
    assert.equal(require('../package.json').scripts['apple:check-auto'], 'node scripts/asc.js checar-auto');
    console.log('✓ App Store publica após aprovação e preserva versões já aprovadas de novas submissões');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
