'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.join(__dirname, '..');
const checker = path.join(root, 'scripts/check-segredos-das-functions.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scoreplace-deploy-segredos-'));

try {
  const cli = path.join(tmp, 'firebase.js');
  const stub = path.join(tmp, 'auth-stub.js');
  const ps = path.join(tmp, 'ps');
  fs.writeFileSync(ps, '#!/bin/sh\nprintf "1 %s\\n" "$SP_TEST_PARENT_COMMAND"\n');
  fs.chmodSync(ps,0o755);
  fs.writeFileSync(cli, `
    const {spawnSync} = require('node:child_process');
    const result = spawnSync(process.execPath, [process.env.SP_CHECKER], {stdio:'inherit'});
    process.exit(result.status);
  `);
  fs.writeFileSync(stub, `
    const Module = require('node:module');
    const load = Module._load;
    Module._load = function(name, ...args) {
      if (name.endsWith('/google-auth-library')) return {
        GoogleAuth: class { async getClient() { return {getAccessToken: async()=>({token:'teste'})}; } }
      };
      return load.call(this,name,...args);
    };
    global.fetch = async function(url) {
      return {ok:!url.includes('/FIELD_VITALS_HMAC_KEY'),status:403};
    };
  `);

  function run(real, claimed) {
    const args = real ? [cli, 'deploy', '--only', 'functions:' + real] : [checker];
    const result = spawnSync(process.execPath, args, {cwd:root, encoding:'utf8', timeout:25000,
      env:{...process.env, SP_CHECKER:checker, NODE_OPTIONS:'-r ' + stub,
        PATH:tmp + path.delimiter + process.env.PATH,
        SP_TEST_PARENT_COMMAND:real ? 'node /cli/firebase.js deploy --only functions:' + real : 'node /cli/other.js',
        SP_MAIN_DEPLOY_TARGETS:claimed ? 'functions:' + claimed : ''}});
    return {status:result.status, log:result.stdout + result.stderr};
  }

  const selected = run('syncDiscoveryFeed','syncDiscoveryFeed');
  assert.equal(selected.status,0,selected.log);
  for (const [real,claimed] of [
    ['recordFieldVitals','recordFieldVitals'],
    ['recordFieldVitals','syncDiscoveryFeed'],
    [null,'syncDiscoveryFeed'],
    ['syncDiscoveryFeed',null],
  ]) {
    const result = run(real,claimed);
    assert.equal(result.status,1,result.log);
    assert.match(result.log,/FIELD_VITALS_HMAC_KEY.*HTTP 403/);
  }
} finally {
  fs.rmSync(tmp,{recursive:true,force:true});
}
