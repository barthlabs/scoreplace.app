'use strict';
const { execFileSync, spawnSync } = require('node:child_process');

function latestPresenceSource(rows, root) {
  const commits = ['sp-op-presence-v2', 'sp-op-presence-wo-v2'].map(name => {
    const matches = rows.filter(row => row.name === name);
    const unique = [...new Set(matches.map(row => row.commit))];
    if (unique.length !== 1 || !/^[a-f0-9]{40}$/.test(unique[0]) ||
        spawnSync('git', ['merge-base','--is-ancestor',unique[0],'HEAD'], {cwd:root}).status !== 0)
      throw Error('corte regional inválido: ' + name);
    return unique[0];
  });
  const ancestor = (a,b) => spawnSync('git', ['merge-base','--is-ancestor',a,b], {cwd:root}).status === 0;
  if (ancestor(commits[0], commits[1])) return commits[1];
  if (ancestor(commits[1], commits[0])) return commits[0];
  throw Error('cortes regionais divergentes');
}
if (require.main === module) {
  const fs = require('node:fs');
  process.stdout.write(latestPresenceSource(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), process.cwd()));
}
module.exports = { latestPresenceSource };
