'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const files = [
  ['functions/operation-receipt-core.js', 'functions-autodraw/operation-receipt-core.js'],
  ['functions-autodraw/tournament-contingency-session.js', 'functions/tournament-contingency-session.js'],
  ['js/views/tournament-contingency-protocol.js', 'functions/vendor/tournament-contingency-protocol.js']
];
const check = process.argv.includes('--check');
for (const [source,target] of files) {
  const expected = fs.readFileSync(path.join(root,source));
  const destination = path.join(root,target);
  if (!check) fs.writeFileSync(destination,expected);
  else if (!fs.existsSync(destination) || !expected.equals(fs.readFileSync(destination))) {
    console.error(target + ' fora de sincronia; rode node scripts/sync-operation-receipt-core.js');
    process.exitCode = 1;
  }
}
if (!process.exitCode) console.log('✓ protocolos de recibos e do Modo Quadra sincronizados');
