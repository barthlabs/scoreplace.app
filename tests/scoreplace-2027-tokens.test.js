'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const tokens=JSON.parse(fs.readFileSync(path.join(root,'design/scoreplace-tokens.json'),'utf8'));
function lum(hex){
 let h=hex.slice(1);if(h.length===3)h=h.split('').map(c=>c+c).join('');
 assert.match(h,/^[0-9a-f]{6}$/i);
 const c=h.match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return .2126*c[0]+.7152*c[1]+.0722*c[2];
}
function contrast(a,b){a=lum(a);b=lum(b);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}
for(const [fg,bg] of [
 ['--ds-text-primary','--ds-surface'],['--ds-text-secondary','--ds-surface'],
 ['--ds-notification-action-text','--ds-notification-action-bg'],
 ['--ds-notification-action-text','--ds-notification-action-hover'],
 ['--ds-home-casual-text','--ds-home-casual-bg'],
 ['--ds-home-tournaments-text','--ds-home-tournaments-bg'],
 ['--ds-home-presence-text','--ds-home-presence-bg'],
 ['--ds-nav-text','--ds-blue-nav'],['--ds-nav-text-active','--ds-blue-nav'],
 ['--ds-action-attention-text','--ds-action-attention-bg'],
 ['--ds-action-attention-text','--ds-action-attention-hover'],
 ...['--ds-action-success-bg','--ds-action-danger-bg','--ds-action-success-hover','--ds-action-danger-hover'].map(k=>['--ds-notification-action-text',k]),
 ...['--ds-score-text','--ds-score-label','--ds-score-win','--ds-score-loss'].map(k=>[k,'--ds-score-surface'])
]) assert.ok(contrast(tokens[fg],tokens[bg])>=4.5,fg+' / '+bg);
const check=spawnSync(process.execPath,['scripts/scoreplace-design-tokens.cjs','--check'],{cwd:root,encoding:'utf8'});
assert.equal(check.status,0,check.stderr);
console.log('Tokens de design e contraste: OK');
