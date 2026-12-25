'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { alternar } = require('./scoreplace-2027-reversao.cjs');
const refs = ['a1d56f092','561aa2700'];
const repo = path.resolve(__dirname,'..');
function git(args) { return execFileSync('git',args,{cwd:repo,maxBuffer:512*1024*1024,stdio:['ignore','pipe','pipe']}); }
try { git(['rev-parse','--git-dir']); } catch { console.log('SKIP: histórico Git indisponível'); process.exit(0); }
for (const ref of refs) {
  try { git(['cat-file','-e',ref+'^{commit}']); }
  catch { console.log('SKIP: histórico incompleto para '+ref); process.exit(0); }
}
const root = fs.mkdtempSync(path.join(os.tmpdir(),'sp-reversao-historico-'));
try {
  const dirs = refs.map((ref,i) => {
    const dir=path.join(root,String(i));fs.mkdirSync(dir);
    const archive=git(['archive','--format=tar',ref]);
    const tar=spawnSync('tar',['-xf','-','-C',dir],{input:archive,maxBuffer:8*1024*1024});
    if (tar.status !== 0) throw Error('tar: '+tar.stderr);
    return dir;
  });
  alternar(dirs[0],dirs[1]);
  console.log('✓ alternância e integridade verificadas: '+refs.join(' / '));
} finally { fs.rmSync(root,{recursive:true,force:true}); }
