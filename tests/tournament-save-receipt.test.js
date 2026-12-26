'use strict';
const assert = require('node:assert/strict');
const { runSaveSteps, receiptText } = require('../js/views/tournament-form-overview');
(async () => {
  const calls = [];
  const steps = ['form', 'branding', 'tv'].map(key => ({ key, run: async () => { calls.push(key); } }));
  assert.deepEqual((await runSaveSteps(steps)).map(r => r.status), ['applied', 'applied', 'applied']);
  assert.deepEqual(calls, ['form', 'branding', 'tv']);
  assert.deepEqual(await runSaveSteps([]), []);
  for (let failure = 0; failure < steps.length; failure++) {
    const attempted = [];
    const cause = new Error('private server detail');
    const failing = steps.map(({ key }, i) => ({ key, run: async () => {
      attempted.push(key); if (i === failure) throw cause;
    } }));
    await assert.rejects(runSaveSteps(failing), err => {
      assert.equal(err.cause, cause);
      assert.deepEqual(err.receipt.map(r => r.status), steps.map((_, i) =>
        i < failure ? 'applied' : i === failure ? 'failed' : 'pending'));
      assert(!receiptText(err.receipt, key => key).includes('private server detail'));
      return true;
    });
    assert.deepEqual(attempted, steps.slice(0, failure + 1).map(s => s.key));
  }
  await assert.rejects(runSaveSteps([{ key: 'tv', run: async () => {
    throw Object.assign(new Error('private'), { code: 'functions/permission-denied' });
  } }]), err => {
    assert.equal(err.receipt[0].reason, 'permission-denied');
    assert.match(receiptText(err.receipt, key => key), /reason.permission-denied/);
    return true;
  });
  const unchanged = await runSaveSteps([{ key: 'tv', run: async () => false }]);
  assert.equal(unchanged[0].status, 'unchanged');
  assert.equal(receiptText(null, key => key), '');
  console.log('✓ recibo: ordem, falhas parciais, pendências e ausência de alteração');
})().catch(error => { console.error(error); process.exitCode = 1; });
