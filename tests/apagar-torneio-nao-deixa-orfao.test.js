/* Apagar torneio apaga TUDO dele — node tests/apagar-torneio-nao-deixa-orfao.test.js
 *
 * Regra do dono (01/ago/2026, sobre o sandbox): _"os dados do SB devem ficar apenas enquanto
 * existe o SB. ao apagar o SB deve apagar tudo relativo a ele para não persistir."_
 *
 * MEDIDO NO BANCO antes do conserto: `collectionGroup('results')` tinha 211 documentos de
 * placar e SÓ 60 eram de torneio vivo — 151 órfãos, 85 deles de sandboxes já apagados. A
 * causa era literal: `deleteTournament` era UMA LINHA que apagava só o doc do torneio, e o
 * Firestore não apaga subcoleção junto com o pai. Órfão não é dado inerte: ele responde à
 * consulta por uid e reaparece no histórico das pessoas (foi o "(SB) Torneio de Férias" na
 * ficha da Lucia Helena — ver tests/jogo-so-com-placar.test.js).
 *
 * A remoção da raiz agora é uma callable autenticada. Só depois da confirmação o cliente
 * remove a cópia visual; `purgeTournamentCopies` é o único responsável por limpar filhos.
 *
 * Ver project_game_counts_only_with_score_partner_opponent, project_sandbox_tournament.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { window, sandbox } = require('./headless.js');

vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'firebase-db.js'), 'utf8'),
  sandbox, { filename: 'firebase-db.js' });
const DB = window.FirestoreDB;

let pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.error('  ✗', m); } }
function eq(a, b, m) { ok(a === b, m + ' — esperado ' + JSON.stringify(b) + ', veio ' + JSON.stringify(a)); }

(async function () {
  console.log('\n▸ apagar só confirma depois da callable do servidor');
  {
    DB.db = {};
    let chamada = null;
    DB._callFn = async function (nome, payload) { chamada = { nome, payload }; return { deleted: true }; };
    await DB.deleteTournament('tour_x');
    eq(chamada && chamada.nome, 'deleteTournament', 'o cliente dispara a callable certa');
    eq(chamada && chamada.payload && chamada.payload.tournamentId, 'tour_x', 'e envia somente o id');
  }

  console.log('▸ erro do servidor chega à tela; apagar não vira sumiço local');
  {
    DB.db = {};
    DB._callFn = async function () { throw new Error('permission-denied'); };
    let falhou = false;
    try { await DB.deleteTournament('tour_err'); } catch (e) { falhou = /permission-denied/.test(e.message); }
    ok(falhou, 'a rejeição da CF não é engolida pelo cliente');
  }

  console.log('▸ quem apaga o índice de descoberta é o SERVIDOR, e está escrito');
  {
    /* ⭐ 2.1.79 — A OUTRA METADE DA ASSERÇÃO INVERTIDA LÁ EM CIMA.
     * Tirar a tentativa do cliente só é seguro se a remoção EXISTIR do outro lado. E,
     * como no bloco de `matches`, "o servidor limpa" não pode ser promessa: tem que
     * estar escrito no gatilho. Por FONTE, que é o que este arquivo alcança.
     * ⛔ O QUE ESTE TESTE **NÃO** PROVA, e não pode fingir que prova: que a regra nega o
     * cliente em tempo de execução. O Firestore daqui é de mentira — o `delete()` dele
     * ANOTA e pronto, não conhece autorização nenhuma. Regra se prova dirigindo as rules
     * reais no emulador (é o que as suítes `rules-*` fazem). Aqui se prova TEXTO. */
    const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
    const _i = rules.indexOf('match /discoveryFeed/{');
    const blocoFeed = _i >= 0 ? rules.slice(_i, rules.indexOf('\n    }', _i)) : '';
    ok(/allow write:\s*if false/.test(blocoFeed),
      'a regra de discoveryFeed nega `write` ao cliente (é POR ISSO que ele não tenta)');

    const cf = fs.readFileSync(path.join(__dirname, '..', 'functions', 'index.js'), 'utf8');
    // ⛔ ANCORA NO `exports.` e no FIM do gatilho — as duas lições do bloco de `matches`:
    // o nome solto aparece em comentário, e janela de N caracteres quebra quando alguém
    // acrescenta um comentário.
    const gatilho = function (nome) {
      const a = cf.indexOf('exports.' + nome + ' =');
      if (a < 0) return '';
      const b = cf.indexOf('\nexports.', a + 10);
      return cf.slice(a, b > a ? b : undefined);
    };
    const sync = gatilho('syncDiscoveryFeed');
    const purge = gatilho('purgeTournamentCopies');

    ok(/onDocumentWritten/.test(sync) && /"tournaments\/\{tid\}"/.test(sync),
      'syncDiscoveryFeed escuta o documento do torneio');
    ok(/collection\("discoveryFeed"\)/.test(sync) && /tx\.delete\(feedRef\)/.test(sync),
      'e apaga o doc do feed quando o torneio some ou deixa de ser público');

    ok(/onDocumentDeleted/.test(purge) && /"tournaments\/\{tid\}"/.test(purge),
      'purgeTournamentCopies dispara no APAGAR do torneio');
    ok(/collection\("discoveryFeed"\)\.doc\(tid\)\.delete\(\)/.test(purge),
      'e apaga discoveryFeed/{tid} INCONDICIONALMENTE (a rede que cobre o guard de isPublic do outro)');

    /* ⛔ E ESSE PASSO NÃO PODE SER MUDO — dívida registrada na L0.R0.4 e fechada em
     * 13/set/2026. Era `try { ... } catch (e) {}`: não registrava o erro e não entrava no
     * contador, então o resumo do log dizia EXATAMENTE o mesmo tendo o feed sido limpo ou
     * não. Hoje não falha; no dia em que falhar, o torneio sumiria de todo lugar MENOS da
     * descoberta, e ninguém ficaria sabendo. Os outros quatro passos sempre registraram e
     * contaram. ⚠️ Medido antes de mexer: das 5 ocorrências de `catch (e) {}` em
     * functions/index.js, as outras 4 são `getUser()` sondando existência — controle de
     * fluxo legítimo, não silêncio. Era um caso só. */
    const passo5 = purge.slice(purge.indexOf('collection("discoveryFeed")') - 200,
                               purge.indexOf('const resumo'));
    ok(!/catch \(e\) \{\}/.test(passo5),
      '⛔ o passo do feed NÃO engole mais a falha em silêncio');
    ok(/conta\.discoveryFeed = "FALHOU"/.test(passo5) && /console\.error\(/.test(passo5),
      '⭐ se falhar, ele GRITA — no log de erro e no resumo da própria varredura');
    ok(/conta\.discoveryFeed = "apagado"/.test(passo5),
      '⭐ e quando dá certo, o resumo também diz — os dois casos passam a ser distinguíveis');
    const resumoLinha = purge.slice(purge.indexOf('const resumo'), purge.indexOf('const resumo') + 200);
    ok(/Object\.keys\(conta\)/.test(resumoLinha),
      'o resumo do log é montado do MESMO contador em que o passo 5 agora escreve');

    // ⛔ E o cliente não pode voltar a tentar por outro caminho.
    const cliente = fs.readFileSync(path.join(__dirname, '..', 'js', 'firebase-db.js'), 'utf8');
    ok(!/collection\(['"]discoveryFeed['"]\)\s*\.\s*doc\([^)]*\)\s*\.\s*delete\(/.test(cliente),
      'js/firebase-db.js não tem writer de discoveryFeed (o natimorto da 1.6.78 não volta)');
    const deletar = cliente.slice(cliente.indexOf('async deleteTournament'), cliente.indexOf('\n  async loadAllTournaments'));
    ok(/_callFn\('deleteTournament'/.test(deletar), 'o cliente só dispara `deleteTournament` no servidor');
    ok(!/\.delete\(\)/.test(deletar), 'e não mantém uma exclusão direta como queda');

    const apagar = gatilho('deleteTournament');
    ok(/onCall/.test(apagar) && /_isTournamentOrgCaller/.test(apagar),
      'a CF exige autenticação e autoridade do organizador pelo documento fresco');
    ok(/await db\.runTransaction/.test(apagar) && /tx\.delete\(ref\)/.test(apagar), 'a CF só responde após a transação que apaga a raiz');

    const tela = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'tournaments-enrollment.js'), 'utf8');
    const ui = tela.slice(tela.indexOf('window.deleteTournamentFunction'), tela.indexOf('// Liga active toggle'));
    ok(ui.indexOf('deleteTournament(tId).then') < ui.indexOf('tournaments.splice'),
      'a tela remove da memória somente depois da confirmação da CF');

    const store = fs.readFileSync(path.join(__dirname, '..', 'js', 'store.js'), 'utf8');
    const usos = store.match(/scoreplace_deleted_ids/g) || [];
    ok(usos.length === 1 && /localStorage\.removeItem\('scoreplace_deleted_ids'\)/.test(store),
      'resíduo de versões antigas é apagado no boot, sem filtro local persistente');
    const liga = fs.readFileSync(path.join(__dirname, '..', 'js', 'views', 'bracket-logic.js'), 'utf8');
    ok(!/_deletedTournamentIds|_deletedIds/.test(liga),
      'o agendador não carrega mais uma lista local de torneios supostamente apagados');
  }

  console.log('▸ a lista de subcoleções é a das regras do Firestore');
  {
    const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
    // começa DEPOIS da linha do próprio `match /tournaments/{tournamentId}` — senão o
    // primeiro casamento do regex é o pai, não uma subcoleção.
    const _ini = rules.indexOf('match /tournaments/{tournamentId}');
    const dentro = rules.slice(rules.indexOf('\n', _ini));
    const subs = [];
    const re = /match \/(\w+)\/\{/g;
    let m;
    while ((m = re.exec(dentro.slice(0, dentro.indexOf('\n    }')))) !== null) subs.push(m[1]);
    // O servidor enumera todas as subcoleções, independentemente das permissões
    // de escrita do cliente. A antiga lista no navegador não tinha consumidor.
    const doServidor = subs.slice();
    ok(subs.length >= 2, 'achou as subcoleções nas regras (' + subs.join(', ') + ')');

    // ⛔ "o servidor limpa" não pode ser promessa: tem que estar escrito no gatilho.
    if (doServidor.length) {
      const cf = fs.readFileSync(path.join(__dirname, '..', 'functions-autodraw', 'index.js'), 'utf8');
      // ⛔ ANCORA NO `exports.`, não no nome solto: a palavra aparece em COMENTÁRIO antes
      // do gatilho, e o indexOf pegava o comentário — recortando a região errada do arquivo.
      const i = cf.indexOf('exports.tournamentMirror');
      // ⛔ ANCORA NO FIM DO GATILHO, não numa janela de N caracteres: um comentário a mais
      // empurra o código pra fora e o teste 'falha' sem que nada tenha regredido.
      const _fim = i >= 0 ? cf.indexOf('\nexports.', i + 10) : -1;
      const trecho = i >= 0 ? cf.slice(i, _fim > i ? _fim : undefined) : '';
      ok(/after && event\.data\.after\.exists\) \? .* : null|apagado/.test(trecho),
        'o gatilho trata o torneio APAGADO (é ele que limpa o que o cliente não pode)');
      ok(/lote\.delete\(d\.ref\)/.test(trecho),
        'e apaga os documentos do espelho de verdade — senão "o servidor limpa" é só promessa');
      ok(!('_tournamentSubcollections' in DB) && !('_deleteSubcollection' in DB),
        'cliente não mantém lista ou apagador sem consumidor');
      /* ⛔ 2.2 — E AGORA POR NOME, que é a parte que faltava. Antes eu só exigia que o
       * gatilho TIVESSE código de apagar; ele tem, mas varria uma LISTA À MÃO — e à mão ela
       * havia esquecido QUATRO (`grupos`, `checkedIn`, `woLog`, `woClaims`), além das duas
       * novas do avanço. O teste passava e o órfão nascia igual.
       * ⚠️ E NÃO LEIO TEXTO: agora a lista do gatilho DERIVA de `_tSplit.PESADOS`, então
       * varrer o arquivo por nomes literais voltaria a mentir. Eu REPRODUZO a derivação
       * contra o mesmo vendor que a CF carrega, e comparo com o que as regras exigem. */
      const _split = require(path.join(__dirname, '..', 'functions-autodraw', 'vendor', 'tournament-split-core.js'));
      const _iL = trecho.indexOf('.concat([');
      const _extras = _iL >= 0 ? trecho.slice(_iL, trecho.indexOf('])', _iL)) : '';
      const _efetiva = (_split.PESADOS || []).map(function (n) { return _split.colecaoDaParte(n); })
        .concat((_extras.match(/'([a-zA-Z]+)'/g) || []).map(function (x) { return x.replace(/'/g, ''); }));
      /* ⛔ E CONFIRO OS DOIS LADOS. Reproduzir a derivação prova que os NOMES estão certos,
       * mas não que o gatilho use essa fonte: troquei `_tSplit.PESADOS` por `['inscritos']`
       * lá dentro e este teste continuou VERDE. Então exijo também a expressão. */
      ok(/_tSplit\.PESADOS\.map\(/.test(trecho) && /_tSplit\.colecaoDaParte\(/.test(trecho),
        '⭐ o gatilho DERIVA de _tSplit.PESADOS (traduzido por colecaoDaParte), não de lista à mão');
      ok(_efetiva.length >= 10, 'a lista do gatilho deriva da fonte de verdade (' + _efetiva.length + ' coleções)');
      /* ⛔ E A LIMPEZA AUTORITATIVA NÃO É ESTA LISTA À MÃO. Quem apaga de verdade ao
       * apagar o torneio é `purgeTournamentCopies`, que ENUMERA as subcoleções por
       * `listCollections()` — então subcoleção nova, e `results` entre elas, nasce coberta
       * sem entrar em lista nenhuma. Exigir o nome na lista do espelho reprovava `results`
       * por um defeito que não existe.
       * ⚠️ E não leio nome solto: exijo a enumeração E o apagamento DENTRO do recorte da
       * função, senão a checagem passaria olhando comentário. */
      const _cfP = fs.readFileSync(path.join(__dirname, '..', 'functions', 'index.js'), 'utf8');
      const _iP = _cfP.indexOf('exports.purgeTournamentCopies');
      const _fP = _iP >= 0 ? _cfP.indexOf('\nexports.', _iP + 10) : -1;
      const _purge = _iP >= 0 ? _cfP.slice(_iP, _fP > _iP ? _fP : undefined) : '';
      const _enumera = /\.listCollections\(\)/.test(_purge) && /batch\.delete\(/.test(_purge);
      ok(_enumera,
        '⭐⭐ `purgeTournamentCopies` ENUMERA as subcoleções e apaga — é a limpeza autoritativa,'
        + ' e é ela que cobre o que nenhuma lista à mão nomeia');
      doServidor.forEach(function (s) {
        ok(_efetiva.indexOf(s) >= 0 || _enumera,
          '⭐ "' + s + '" é limpo pelo servidor (lista do espelho ou enumeração do purge)');
      });
    }
  }


  const assert = require('node:assert/strict');
  const crypto = require('node:crypto');
  const {deleteReserved}=require('../functions/offline-tournament-delete');
  const {withoutDeleteHandler}=require('../scripts/check-tournament-contingency-writers');
  const source=fs.readFileSync(path.join(__dirname,'../functions/index.js'),'utf8');
  const nonDeleteChange=source.replace('exports.setTournamentPresence =','exports.renamedPresence =');
  assert.notEqual(withoutDeleteHandler(source),withoutDeleteHandler(nonDeleteChange));
  assert.equal(withoutDeleteHandler(source),withoutDeleteHandler(source.replace(
    'const { deleteReserved } = require("./offline-tournament-delete");',
    'const { deleteReserved } = require("./offline-tournament-delete.js");')));
  class HttpsError extends Error {
    constructor(code,message,details) { super(message); Object.assign(this,{code,details}); }
  }
  const uid='owner';
  const permit={sessionId:crypto.randomUUID(),deviceId:crypto.randomUUID(),sessionProof:'a'.repeat(64),cursor:2};
  const proofHash=crypto.createHash('sha256').update(permit.sessionProof).digest('hex');
  const makeRef=path=>({path,id:path.split('/').at(-1),parent:{id:path.split('/').at(-2)},
    collection:name=>makeRef(path+'/'+name),doc:id=>makeRef(path+'/'+id)});
  const db={collection:makeRef,doc:makeRef};
  const ref=makeRef('tournaments/tour_test');
  const owner={creatorUid:uid,organizerUid:uid,status:'active',_nPartes:{matches:1}};
  const bindings=new Map([
    ['_meta/tournamentContingency',{enabled:true,schema:1,writerProof:'a'.repeat(64)}],
    ['offlineTournamentLocks/tour_test',{...permit,proofHash,ownerUid:uid,schema:1,handoffUntil:null}],
    ['offlineOrganizerLocks/owner',{sessionId:permit.sessionId,tournamentId:'tour_test'}]
  ]);
  const collections={matches:[{jogo:{scoreP1:0,scoreP2:0}}],grupos:[],registrations:[]};
  const writes=[];
  const tx={
    async get(doc) {
      if (Object.hasOwn(collections,doc.id)) {
        const rows=collections[doc.id];
        return {size:rows.length,docs:rows.map(row=>({data:()=>row}))};
      }
      return {exists:bindings.has(doc.path),data:()=>bindings.get(doc.path)};
    },
    create(doc,value){writes.push(['create',doc.path]);bindings.set(doc.path,value);},
    delete(doc){writes.push(['delete',doc.path]);bindings.delete(doc.path);}
  };
  const run=(tournament=owner,actor=uid,auth=permit)=>deleteReserved(tx,db,ref,tournament,actor,auth,HttpsError);
  const reason=name=>error=>error.details?.reason===name;
  await assert.rejects(run({...owner,tournamentStarted:1}),reason('delete-offline-started'));
  await assert.rejects(run({...owner,_nPartes:{matches:2}}),reason('delete-offline-reservation'));
  await assert.rejects(run({...owner,rodadas:[{jogos:[{sets:[{s1:6,s2:4}]}]}]}),reason('delete-offline-started'));
  collections.matches[0].jogo.scoreP1=6;
  await assert.rejects(run(),reason('delete-offline-started'));
  collections.matches[0].jogo.scoreP1=0;
  collections.registrations=[{paymentState:'paid'}];
  await assert.rejects(run(),reason('delete-offline-billing'));
  collections.registrations=[];
  await assert.rejects(run(owner,uid,{...permit,deviceId:crypto.randomUUID()}),reason('invalid-session'));
  await assert.rejects(run(owner,uid,{...permit,cursor:1}),reason('gap'));
  assert.deepEqual(writes,[]);
  await run();
  assert.deepEqual(writes,[
    ['create','offlineTournamentArchives/'+permit.sessionId],
    ['delete','offlineTournamentLocks/tour_test'],
    ['delete','offlineOrganizerLocks/owner'],
    ['delete','tournaments/tour_test']
  ]);
  await run(null);
  await assert.rejects(run(null,'other'),reason('delete-offline-reservation'));
  await assert.rejects(run(null,uid,{...permit,sessionProof:'b'.repeat(64)}),reason('delete-offline-reservation'));
  assert.equal(writes.length,4,'retry autorizado não grava de novo');
  for (const [locale,label] of [['pt','Modo Offline'],['en','Offline Mode']]) {
    const context={window:{_translations:{}}};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/i18n-'+locale+'.js'),'utf8'),context);
    assert.equal(context.window._translations[locale]['contingency.localError'],label);
  }

  console.log('\n' + (fail ? '✗ ' + fail + ' falha(s), ' : '✓ ') + pass + ' asserções');
  process.exit(fail ? 1 : 0);
})().catch(error=>{console.error(error);process.exitCode=1;});
