#!/usr/bin/env node
'use strict';

// Catálogo somente de leitura. A definição do hook não muda quando as skills mudam.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const MAX_FRONTMATTER_BYTES = 4096;
const MAX_DESCRIPTION_CHARS = 220;
const MAX_CONTEXT_CHARS = 5000;
const MAX_SKILLS = 40;

function scalar(value) {
  const s = value.trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    try { return JSON.parse(s); } catch { return ''; }
  }
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s;
}

function frontmatter(file) {
  let fd;
  try {
    if (!fs.lstatSync(file).isFile()) return null;
    fd = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(MAX_FRONTMATTER_BYTES);
    const size = fs.readSync(fd, buffer, 0, buffer.length, 0);
    const head = buffer.toString('utf8', 0, size);
    const match = head.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!match) return null;
    const lines = match[1].split(/\r?\n/);
    let name = '';
    let description = '';
    for (let i = 0; i < lines.length; i++) {
      let m = lines[i].match(/^name:\s*(.*)$/);
      if (m) { name = scalar(m[1]); continue; }
      m = lines[i].match(/^description:\s*(.*)$/);
      if (!m) continue;
      if (m[1] === '>' || m[1] === '|') {
        const parts = [];
        while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || !lines[i + 1].trim())) {
          parts.push(lines[++i].trim());
        }
        description = parts.join(' ');
      } else {
        description = scalar(m[1]);
      }
    }
    if (!/^[a-z0-9-]{1,64}$/.test(name) || !description.trim()) return null;
    return { name, description: description.replace(/\s+/g, ' ').trim().slice(0, MAX_DESCRIPTION_CHARS) };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function catalogForRoot(root) {
  const skillsDir = path.join(root, '.agents/skills');
  let dirs;
  try { dirs = fs.readdirSync(skillsDir, { withFileTypes: true }); } catch { return []; }
  return dirs.filter(dir => dir.isDirectory() && dir.name.startsWith('scoreplace-'))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .slice(0, MAX_SKILLS)
    .map(dir => {
      const meta = frontmatter(path.join(skillsDir, dir.name, 'SKILL.md'));
      return meta && meta.name === dir.name ? meta : null;
    })
    .filter(Boolean);
}

function renderContext(skills) {
  let output = 'Scoreplace: use scoreplace-agente-universal como roteiro de coordenação. Selecione e leia as skills pertinentes em .agents/skills/<nome>/SKILL.md antes de trabalhar. Quando uma decisão aprovada criar ou mudar um padrão reutilizável, atualize a skill correspondente junto com o código e os testes. A skill scoreplace-discutir-decisoes só é usada quando o dono a acionar explicitamente. Catálogo atual:';
  for (const skill of skills) {
    const line = `\n- ${skill.name}: ${skill.description}`;
    if (output.length + line.length > MAX_CONTEXT_CHARS) break;
    output += line;
  }
  return output;
}

if (require.main === module) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: renderContext(catalogForRoot(ROOT))
    }
  }) + '\n');
}

module.exports = { frontmatter, catalogForRoot, renderContext };
