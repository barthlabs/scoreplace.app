/* CRASE DENTRO DE TEMPLATE LITERAL DERRUBA A TELA — e o `node --check` NÃO pega.
 *
 * Incidente de 14/ago/2026 (1.8.72, produção): "voltou a merda da tela preta sem
 * renderizar porra nenhuma". Causa: num comentário HTML DENTRO do template
 * literal do hero da dashboard eu escrevi o nome de uma classe entre CRASES
 * (`.sp-name-fit`). Crase FECHA o template — o texto entre elas virou CÓDIGO e o
 * resto virou outro template. O arquivo continuou passando no `node --check`
 * (ficou sintaticamente válido por acaso) e explodiu em RUNTIME:
 * `ReferenceError: name is not defined` → renderDashboard morre → tela preta.
 *
 * ⚠️ POR QUE PASSOU PELA MINHA VERIFICAÇÃO: eu conferi a saudação no navegador
 * COPIANDO o markup na mão, em vez de exercitar o caminho real do arquivo. O
 * markup copiado estava certo; o arquivo, não. Verificação que não passa pelo
 * código real não é verificação.
 *
 * Esta suíte trava as DUAS pontas:
 *   (1) a CLASSE — nenhum comentário HTML dentro de js/ pode conter crase;
 *   (2) o CASO — o template do hero da dashboard é avaliado de verdade e tem
 *       que produzir HTML começando pelos cartões.
 *
 * Mesma família do `<script>` sem fechamento (v0.16.11) e do regex DOTALL que
 * corrompeu o plist: erro que o validador de sintaxe não vê.
 *
 * Rodado por: npm test (tests/run-unit.js)
 */
'use strict';
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('  ✗', m); } };
console.log('──── template-literal-nao-quebra ────');

const ROOT = path.join(__dirname, '..');

// ── (1) A CLASSE: comentário HTML com crase em qualquer .js ────────────────
function todosOsJs(dir, out) {
  out = out || [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) todosOsJs(p, out);
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
const arquivos = todosOsJs(path.join(ROOT, 'js'));
ok(arquivos.length > 30, 'varredura alcançou os arquivos de js/ (' + arquivos.length + ')');

const suspeitos = [];
for (const f of arquivos) {
  const src = fs.readFileSync(f, 'utf8');
  const re = /<!--[\s\S]*?-->/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[0].indexOf('`') !== -1) {
      suspeitos.push(path.relative(ROOT, f) + ':' + src.slice(0, m.index).split('\n').length);
    }
  }
}
ok(suspeitos.length === 0,
   '🔒 nenhum comentário HTML em js/ contém CRASE — dentro de template literal ela fecha a string e o texto vira código · achados: ' + suspeitos.join(', '));

// ── (2) O CASO: o template do hero da dashboard é AVALIADO ────────────────
// Não basta a varredura: ela pega a forma conhecida. Aqui o bloco real do
// arquivo é executado como template e tem que produzir os cartões de Início.
let html = null, erro = null;
try {
  html = require('./helpers-dashboard-home-render').renderHome('Rodrigo');
} catch (e) { erro = e; }
ok(!erro, 'template da entrada avalia sem explodir');
ok(html && /^\s*<section[^>]*aria-label="Início"[^>]*>\s*<div class="sp-home-sections">/.test(html),
   'região Início começa pelos cartões');
ok(html && !/Rodrigo/.test(html) && !html.includes('sp-home-greeting'), 'entrada sem saudação nem nome');
ok(html && html.includes('#meus-torneios') && html.includes('_openCasualMatch') && html.includes('#presence'), 'entrada mantém as três ações');
ok(html && html.length > 400, 'HTML com corpo de verdade');

// ── (3) o lembrete de que a sintaxe sozinha não prova nada ────────────────
// Um arquivo com o bug PASSA no node --check; foi assim que ele chegou em
// produção. A asserção existe pra que ninguém troque esta suíte por "mas o
// node --check está verde".
const comBug = 'var a = `texto <!-- veja `.classe` aqui --> fim`;';
let sintaxeOk = true;
try { new Function(comBug); } catch (e) { sintaxeOk = false; }
ok(sintaxeOk,
   '🔒 o padrão do incidente PASSA num validador de sintaxe — por isso a varredura acima existe');

console.log('template-literal-nao-quebra:', pass, 'ok,', fail, 'falhas');
if (fail > 0) process.exit(1);
