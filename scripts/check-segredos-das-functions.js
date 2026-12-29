#!/usr/bin/env node
/* check-segredos-das-functions.js — TRAVA: todo segredo que o código exige tem de existir
 * e ser LEGÍVEL pela conta de publicação ANTES do deploy.
 *
 * POR QUE EXISTE (22/set/2026). A leva 1 da reforma criou uma função com segredo próprio e
 * o deploy falhou TRÊS vezes seguidas, com erros diferentes, porque as permissões de
 * segredo são QUATRO e cada uma só aparece depois que a anterior sai:
 *   1. `secretAccessor` na conta de PUBLICAÇÃO   → ler o valor
 *   2. `secretmanager.viewer` na conta de PUBLICAÇÃO → `secrets.get`, o METADADO, que a
 *      CLI consulta antes de subir. O 403 dela não parece problema de segredo.
 *   3. `secretAccessor` na conta de EXECUÇÃO (`<num>-compute@developer`) → é ela que roda
 *   4. `secretmanager.admin` na conta de PUBLICAÇÃO → a CLI tenta conceder o item 3 sozinha
 *
 * ⛔ E o pior desfecho não é o deploy falhar: é ele PASSAR com o segredo ausente. A função
 * sobe, e toda consulta morre em `failed-precondition` — um defeito que só aparece para o
 * usuário, em produção. A trava anterior só conferia `SIGNIN_API_KEY`, fixo no script.
 *
 * O QUE ELA FAZ: lê os `defineSecret("NOME")` do CÓDIGO (nada fixo aqui dentro) e, para
 * cada um, confere METADADO e VALOR com a credencial em uso.
 *
 * Uso:  node scripts/check-segredos-das-functions.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('node:child_process');

const RAIZ = path.resolve(__dirname, '..');
const CODEBASES = ['functions', 'functions-autodraw', 'functions-stripe'];
const PROJETO = process.env.SP_PROJETO || 'scoreplace-app';

function segredosDoCodigo(codebases = CODEBASES) {
  const achados = new Map();   // nome → arquivos
  codebases.forEach((cb) => {
    const dir = path.join(RAIZ, cb);
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).filter((f) => f.endsWith('.js')).forEach((f) => {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      const re = /defineSecret\(\s*["']([A-Z0-9_]+)["']\s*\)/g;
      let m;
      while ((m = re.exec(src))) {
        if (!achados.has(m[1])) achados.set(m[1], []);
        achados.get(m[1]).push(cb + '/' + f);
      }
    });
  });
  return achados;
}

function nomesDoLote(valor) {
  const partes = String(valor || '').split(',');
  if (partes.length > 10 || !partes.every(item => /^functions:[A-Za-z0-9_]+$/.test(item))
      || new Set(partes).size !== partes.length) return null;
  return partes.map(item => item.slice('functions:'.length)).sort();
}

function loteNominal(valor, pai = process.ppid, executar = execFileSync) {
  const alvos = nomesDoLote(valor);
  if (!alvos) return null;
  for (let nivel = 0; nivel < 6 && pai > 1; nivel++) {
    let linha;
    try {
      linha = executar('ps', ['-ww', '-p', String(pai), '-o', 'ppid=,command='],
        { encoding:'utf8', timeout:2000 }).trim();
    } catch {
      return null;
    }
    const processo = /^(\d+)\s+(.+)$/.exec(linha);
    if (!processo) return null;
    const comando = processo[2];
    if (/^(?:(?:\S*\/)?node(?:js)?\s+)?(?:\S*\/)?firebase(?:\.js)?\s+deploy(?:\s|$)/.test(comando)) {
      const filtros = [...comando.matchAll(/(?:^|\s)--only(?:=|\s+)([^\s]+)/g)];
      if (filtros.length !== 1) return null;
      const cli = nomesDoLote(filtros[0][1]);
      return cli && cli.join(',') === alvos.join(',') ? alvos : null;
    }
    pai = Number(processo[1]);
  }
  return null;
}

function lerSegredosDoSdk() {
  // Discovery isolado, da mesma forma que o CLI carrega exports. Nenhum handler é invocado.
  const script = `
    const mod = require(process.argv[1]);
    process.stdout.write(JSON.stringify(Object.fromEntries(Object.entries(mod)
      .filter(([,fn]) => typeof fn === 'function' && fn.__endpoint)
      .map(([name,fn]) => [name, fn.__endpoint.secretEnvironmentVariables ?? []]))));
  `;
  return JSON.parse(execFileSync(process.execPath, ['-e', script, path.join(RAIZ, 'functions')], {
    cwd:RAIZ, encoding:'utf8', timeout:15000, maxBuffer:1024*1024,
    stdio:['ignore','pipe','ignore'],
  }));
}

function segredosDoLote(alvos, endpoints, declarados) {
  const extras = new Set();
  const conhecidos = new Map();
  for (const [nome, variaveis] of Object.entries(endpoints)) {
    if (!Array.isArray(variaveis) || variaveis.some(item => !/^[A-Z0-9_]+$/.test(item?.key || ''))) {
      throw Error('metadado de segredos inválido no export ' + nome);
    }
    conhecidos.set(nome, variaveis.map(item => item.key));
    for (const {key} of variaveis) extras.add(key);
  }
  for (const nome of declarados.keys()) {
    if (!extras.has(nome)) throw Error('segredo declarado sem endpoint reconhecido: ' + nome);
  }
  const selecionados = new Map();
  for (const alvo of alvos) {
    if (!conhecidos.has(alvo)) throw Error('export sem metadados do Firebase: ' + alvo);
    for (const chave of conhecidos.get(alvo)) {
      if (!selecionados.has(chave)) selecionados.set(chave, []);
      selecionados.get(chave).push('functions:' + alvo);
    }
  }
  return selecionados;
}

async function conferir(nome, token) {
  const base = 'https://secretmanager.googleapis.com/v1/projects/' + PROJETO + '/secrets/' + nome;
  const cab = { headers: { Authorization: 'Bearer ' + token } };
  const meta = await fetch(base, cab);
  if (!meta.ok) return { ok: false, onde: 'metadado', status: meta.status };
  const valor = await fetch(base + '/versions/latest:access', cab);
  if (!valor.ok) return { ok: false, onde: 'valor', status: valor.status };
  return { ok: true };
}

async function main() {
  const alvos = loteNominal(process.env.SP_MAIN_DEPLOY_TARGETS);
  const endpoints = lerSegredosDoSdk();
  const segredosEndpoint = segredosDoLote(alvos || Object.keys(endpoints), endpoints, segredosDoCodigo(['functions']));
  const segredos = alvos ? segredosEndpoint : new Map([...segredosDoCodigo(), ...segredosEndpoint]);
  if (alvos) console.log('▸ verificando segredos no escopo nominal de ' + alvos.length + ' função(ões)');
  if (!segredos.size) { console.log('✓ nenhum segredo exigido pelo código'); return; }

  let auth;
  try {
    const { GoogleAuth } = require(path.join(RAIZ, 'functions', 'node_modules', 'google-auth-library'));
    auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  } catch (e) {
    // ⛔ FALHA FECHADA. Sair com sucesso aqui deixaria publicar sem NUNCA confirmar o
    // segredo — e o desfecho disso não é deploy quebrado, é a função subir e morrer em
    // produção na primeira consulta. "Não consegui conferir" nunca é "está tudo certo".
    console.error('✗ google-auth-library indisponível — NÃO dá para conferir os segredos.');
    console.error('  Rode dentro do repo, com as dependências de functions/ instaladas.');
    process.exit(1);
  }
  let token;
  try {
    token = (await (await auth.getClient()).getAccessToken()).token;
  } catch (e) {
    console.error('✗ sem credencial para conferir os segredos — NÃO publico às cegas.');
    console.error('  Ligue a conta de serviço: GOOGLE_APPLICATION_CREDENTIALS=<deploy-sa.json>');
    process.exit(1);
  }

  const ruins = [];
  for (const [nome, arquivos] of segredos) {
    const r = await conferir(nome, token);
    if (!r.ok) ruins.push({ nome, arquivos, onde: r.onde, status: r.status });
  }

  if (!ruins.length) {
    console.log('✓ segredos das functions: ' + segredos.size + ' exigido(s) pelo código, todos legíveis');
    return;
  }

  console.error('\n✗ SEGREDO EXIGIDO PELO CÓDIGO E NÃO LEGÍVEL — o deploy passaria e a função');
  console.error('  morreria em produção na primeira consulta:\n');
  ruins.forEach((r) => {
    console.error('  • ' + r.nome + '  (' + r.onde + ': HTTP ' + r.status + ')');
    console.error('      exigido por: ' + r.arquivos.join(', '));
  });
  console.error('\n  São QUATRO concessões, e conceder uma de cada vez custa três deploys:');
  console.error('    gcloud secrets create <NOME> --project=' + PROJETO + ' --replication-policy=automatic --data-file=-');
  console.error('    ...add-iam-policy-binding <NOME> --member=serviceAccount:<PUBLICACAO> --role=roles/secretmanager.secretAccessor');
  console.error('    ...add-iam-policy-binding <NOME> --member=serviceAccount:<PUBLICACAO> --role=roles/secretmanager.viewer');
  console.error('    ...add-iam-policy-binding <NOME> --member=serviceAccount:<PUBLICACAO> --role=roles/secretmanager.admin');
  console.error('    ...add-iam-policy-binding <NOME> --member=serviceAccount:<NUM>-compute@developer.gserviceaccount.com --role=roles/secretmanager.secretAccessor');
  process.exit(1);
}
if (require.main === module) main().catch((e) => {
  console.error('✗ check-segredos-das-functions falhou:', e && e.message);
  process.exit(1);
});
module.exports = { loteNominal, lerSegredosDoSdk, segredosDoCodigo, segredosDoLote };
