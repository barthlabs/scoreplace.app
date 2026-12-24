'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const hook = require('../scripts/hooks/scoreplace-prompt-context.js');

const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scoreplace-skills-'));
const writeSkill = (folder, body) => {
  const dir = path.join(sandboxDir, '.agents/skills', folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), body);
};
try {
  writeSkill('scoreplace-zeta', '---\nname: scoreplace-zeta\ndescription: Primeiro texto.\n---\nCorpo\n');
  writeSkill('scoreplace-alfa', '---\nname: scoreplace-alfa\ndescription: >\n  Decide o padrão\n  aprovado.\n---\nCorpo\n');
  writeSkill('scoreplace-invalida', 'Sem frontmatter');
  const outside = path.join(sandboxDir, 'fora.md');
  fs.writeFileSync(outside, '---\nname: scoreplace-externa\ndescription: Não ler link externo.\n---\n');
  const linked = path.join(sandboxDir, '.agents/skills/scoreplace-externa');
  fs.mkdirSync(linked);
  fs.symlinkSync(outside, path.join(linked, 'SKILL.md'));
  assert.deepEqual(hook.catalogForRoot(sandboxDir).map(x => x.name), ['scoreplace-alfa', 'scoreplace-zeta']);
  assert.equal(hook.catalogForRoot(sandboxDir)[0].description, 'Decide o padrão aprovado.');
  writeSkill('scoreplace-zeta', '---\nname: scoreplace-zeta\ndescription: Texto atualizado.\n---\nCorpo\n');
  assert.match(hook.renderContext(hook.catalogForRoot(sandboxDir)), /Texto atualizado/);
  assert(!hook.renderContext(hook.catalogForRoot(sandboxDir)).includes('scoreplace-invalida'));
  const many = Array.from({ length: 40 }, (_, i) => ({ name: `scoreplace-${i}`, description: 'x'.repeat(220) }));
  assert(hook.renderContext(many).length <= 5000);
  const real = spawnSync(process.execPath, [path.join(__dirname, '../scripts/hooks/scoreplace-prompt-context.js')], { encoding: 'utf8' });
  assert.equal(real.status, 0, real.stderr);
  const output = JSON.parse(real.stdout);
  assert.equal(output.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(output.hookSpecificOutput.additionalContext, /scoreplace-generalizar-torneios/);
  assert.match(output.hookSpecificOutput.additionalContext, /scoreplace-agente-universal/);
  const hosting = JSON.parse(fs.readFileSync(path.join(__dirname, '../firebase.json'), 'utf8')).hosting;
  assert.equal(hosting.public, 'www');
  assert(hosting.ignore.includes('.agents/**') && hosting.ignore.includes('.codex/**'));
  console.log('PASS catálogo das skills: releitura, ordenação, limite e saída do hook');
} finally {
  fs.rmSync(sandboxDir, { recursive: true, force: true });
}
