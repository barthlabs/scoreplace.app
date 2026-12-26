#!/usr/bin/env node
'use strict';
// Recuperação local de trechos para agentes. Nenhuma conexão de rede.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const SOURCES = [
  'docs/SCOREPLACE-2027.md',
  'docs/relatorio-redesenho-scoreplace.md',
  'docs/avaliacao-arquitetura-scoreplace.md',
  'docs/sistema-design-scoreplace.md',
  '.agents/skills/scoreplace-agente-universal/SKILL.md',
  '.agents/skills/scoreplace-continuidade-2027/SKILL.md',
  '.agents/skills/scoreplace-sistema-design/SKILL.md',
  '.agents/skills/scoreplace-interface-canonica/SKILL.md',
  '.agents/skills/scoreplace-divulgacao-progressiva/SKILL.md',
  '.agents/skills/scoreplace-respeitar-escopo/SKILL.md',
  '.agents/skills/scoreplace-pontuacao-classificacao/SKILL.md',
  '.agents/skills/scoreplace-operacao-ao-vivo/SKILL.md',
  '.agents/skills/scoreplace-templates-torneio/SKILL.md',
  '.agents/skills/scoreplace-criar-skills/SKILL.md',
  '.agents/skills/scoreplace-navegacao-ia/SKILL.md',
  'docs/scoreplace-2027-navegacao-ia.md',
  'docs/scoreplace-2027-conhecimento.md',
  '.agents/skills/scoreplace-formatos-conhecimento/SKILL.md',
  'docs/scoreplace-2027-formatos.md',
  'docs/scoreplace-2027-diagnostico-jornada.md'
];
const STOP = new Set('a o as os de da do das dos e em no na nos nas um uma para por com que se ao ou the of to in'.split(' '));
function tokens(value) {
  return (String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(t => t.length > 1 && !STOP.has(t));
}
function digest(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}
function buildIndex(root = ROOT, sources = SOURCES) {
  const chunks = [];
  const realRoot = fs.realpathSync(root);
  for (const source of sources) {
    // O índice lê somente Markdown revisado. Binários e derivados não revisados ficam fora.
    if (typeof source !== 'string' || path.extname(source).toLowerCase() !== '.md') continue;
    const file = path.resolve(realRoot, source);
    if (!file.startsWith(realRoot + path.sep) || !fs.existsSync(file)) continue;
    const real = fs.realpathSync(file);
    if (!real.startsWith(realRoot + path.sep) || !fs.statSync(real).isFile()) continue;
    const text = fs.readFileSync(real, 'utf8');
    const hash = digest(text);
    const lines = text.split('\n');
    let start = 0, heading = '', body = [], size = 0, fence = null;
    function flush() {
      if (!body.length) return;
      const excerpt = body.join('\n').trim();
      if (excerpt) chunks.push({ source, startLine: start + 1, endLine: start + body.length,
        heading, sha256: hash, text: excerpt });
      body = []; size = 0;
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      const h = !fence && !marker && line.match(/^#{1,6}\s+(.+)/);
      if (marker) {
        if (!fence) fence = { char: marker[1][0], length: marker[1].length };
        else if (marker[1][0] === fence.char && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      }
      if (h || size + line.length > 2200 || body.length >= 25) flush();
      if (h) heading = h[1];
      if (!body.length) start = i;
      body.push(line); size += line.length + 1;
    }
    flush();
  }
  return chunks;
}
// BM25 com peso adicional para títulos. O resultado sempre conserva a origem.
function search(query, chunks, limit = 6) {
  const terms = [...new Set(tokens(query))];
  if (!terms.length || !chunks.length) return [];
  const docs = chunks.map(c => {
    const words = tokens(c.text + ' ' + c.heading);
    const counts = new Map();
    for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
    return { c, counts, length: words.length, title: new Set(tokens(c.heading)) };
  });
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length || 1;
  const freq = new Map(terms.map(t => [t, docs.filter(d => d.counts.has(t)).length]));
  const results = docs.map(d => {
    let score = 0;
    for (const t of terms) {
      const tf = d.counts.get(t) || 0;
      if (!tf) continue;
      const idf = Math.log(1 + (docs.length - freq.get(t) + 0.5) / (freq.get(t) + 0.5));
      score += idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * d.length / avg));
      if (d.title.has(t)) score += idf * 0.5;
    }
    return { ...d.c, score: Math.round(score * 1000) / 1000 };
  }).filter(r => r.score > 0);
  return results.sort((a, b) => b.score - a.score || a.source.localeCompare(b.source) || a.startLine - b.startLine)
    .slice(0, Math.max(1, Math.min(20, limit)));
}
if (require.main === module) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const query = args.filter(x => x !== '--json').join(' ').trim();
  if (!query) {
    process.stderr.write('Uso: node scripts/scoreplace-2027-knowledge.js [--json] "consulta"\n');
    process.exitCode = 2;
  } else {
    const hits = search(query, buildIndex());
    if (json) process.stdout.write(JSON.stringify({ query, method: 'bm25-local', results: hits }, null, 2) + '\n');
    else if (!hits.length) process.stdout.write('Nenhum trecho encontrado. Consulte as fontes diretamente.\n');
    else for (const h of hits) process.stdout.write(h.source + ':' + h.startLine + '-' + h.endLine +
      ' | ' + h.heading + ' | sha256 ' + h.sha256 + '\n' + h.text + '\n\n');
  }
}
module.exports = { SOURCES, tokens, buildIndex, search };
