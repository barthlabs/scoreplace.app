/* E2E das TRÊS portas do codebase principal que mudam a categoria: a marca
 * `skillBySportSource` nunca sobrevive à mudança. Roda via:
 *   firebase emulators:exec --only functions,firestore,auth --project demo-scoreplace \
 *     "node functions/test-reconciliacao-marca-emu.js"
 *
 * ⛔ O TOKEN É DE VERDADE, e essa é a parte que não se abre mão: a conta é criada no
 * emulador de Auth, o login sai do próprio emulador (`accounts:signInWithPassword`) e o ID
 * token resultante é CONFERIDO por `verifyIdToken`. O uid que entra na chamada é o que saiu
 * dessa conferência — não um uid escrito à mão.
 *
 * ⛔ MEDIDO EM 22/set/2026, e é por isso que a EXECUÇÃO da porta não passa pelo HTTP do
 * emulador de Functions: dentro daquele runtime o `firebase-admin` é um proxy em que
 * `admin.firestore.FieldValue` NÃO EXISTE, e a chamada morre em
 *     TypeError: Cannot read properties of undefined (reading 'serverTimestamp')
 *     at functions/index.js:3238  /  :2622
 * — linhas ANTIGAS, que funcionam em produção. É artefato do emulador, não defeito do
 * produto, e trocar o produto para agradar o emulador seria estragar o que está certo.
 * Mesma medida já registrada em `tests/fusao-e-volta-no-emulador.test.js`.
 * Então: `index.js` é carregado NESTE processo (admin de verdade, `FieldValue` de verdade)
 * contra os emuladores de Firestore e Auth, e `.run()` executa o MESMO código publicado.
 * ⚠️ E a autenticação não fica sem prova: a recusa SEM token é conferida por chamada HTTP
 * REAL ao emulador de Functions, no fim do arquivo.
 *
 * ⛔ O caso da ELEGIBILIDADE é OUTRO: aquela porta só ACRESCENTA modalidade ausente, nunca
 * altera nem remove. Pedir "categoria alterada" nela seria teste impossível. O caso dela é a
 * marca ÓRFÃ: existia marca sem categoria, e completar a categoria limpa a marca.
 */
const path = require("path");
const admin = require("firebase-admin");
const fetch = require("node-fetch");
/* ⛔ O índice PRIMEIRO: é ele que faz o `initializeApp`. Inicializar aqui antes derrubaria
 * com "app already exists". */
const CF = require(path.join(__dirname, "index.js"));
const db = admin.firestore();

const PROJECT = "demo-scoreplace";
const FN = "http://127.0.0.1:" + (process.env.FUNCTIONS_EMULATOR_PORT || "5001") + "/" + PROJECT + "/us-central1/";
const AUTH = "http://" + (process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099")
  + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key";

let fail = 0, pass = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.error("  ✗ " + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + "  →  " + JSON.stringify(a));

async function criarConta(uid, email) {
  try { await admin.auth().deleteUser(uid); } catch (e) { /* não existia */ }
  await admin.auth().createUser({ uid, email, password: "senha-de-teste-123" });
  const r = await fetch(AUTH, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "senha-de-teste-123", returnSecureToken: true }),
  });
  const body = await r.json();
  if (!body.idToken) throw new Error("emulador de Auth não emitiu ID token: " + JSON.stringify(body));
  return body.idToken;
}

/* O uid e o e-mail vêm da CONFERÊNCIA do ID token, não de um literal. */
/* Token de uma conta que já existe — a prova de posse do número sai daqui. */
async function criarTokenDe(uid, email) {
  const r = await fetch(AUTH, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "senha-de-teste-123", returnSecureToken: true }),
  });
  const body = await r.json();
  if (!body.idToken) throw new Error("emulador de Auth não emitiu ID token para " + uid + ": " + JSON.stringify(body));
  return body.idToken;
}

async function chamar(nome, token, dados) {
  const decodificado = await admin.auth().verifyIdToken(token);
  try {
    const result = await CF[nome].run({
      data: dados || {},
      auth: { uid: decodificado.uid, token: decodificado },
      rawRequest: { headers: {} }, acceptsStreaming: false,
    });
    return { status: 200, body: { result } };
  } catch (e) {
    return { status: (e && e.httpErrorCode && e.httpErrorCode.status) || 500, body: { error: String((e && e.message) || e) } };
  }
}

async function duranteLoteAlvo(alvo, injetar, acao) {
  const batchOriginal = db.batch;
  let injetado = false;
  db.batch = function () {
    const batch = batchOriginal.call(this);
    const commit = batch.commit;
    let escreveAlvo = false;
    for (const metodo of ['update', 'set', 'delete']) {
      const escrever = batch[metodo];
      batch[metodo] = function (ref, ...args) {
        if (ref.path === alvo.path) escreveAlvo = true;
        return escrever.call(this, ref, ...args);
      };
    }
    batch.commit = async function (...args) {
      if (!injetado && escreveAlvo) {
        injetado = true;
        await injetar();
      }
      return commit.apply(this, args);
    };
    return batch;
  };
  try {
    const resultado = await acao();
    ok(injetado, 'a falha dirigida atingiu o lote do torneio sintético');
    return resultado;
  } finally {
    db.batch = batchOriginal;
  }
}

async function testarRecusaAoPerderPerfil() {
  console.log('\\n── mergePhoneAccount: perfil excluído durante a fusão ──');
  const antigo = 'telefone-concorrente-antigo';
  const atual = 'telefone-concorrente-atual';
  const telefone = '+5511955550002';
  const provaAntiga = await criarConta(antigo, 'telefone-concorrente-antigo@teste.local');
  const tokenAtual = await criarConta(atual, 'telefone-concorrente-atual@teste.local');
  await admin.auth().updateUser(antigo, { phoneNumber: telefone });
  const perfil = db.doc('users/' + antigo);
  const torneio = db.doc('tournaments/telefone-concorrente');
  const partida = db.doc('casualMatches/telefone-concorrente');
  await perfil.set({ uid: antigo, displayName: 'Antigo', phone: telefone });
  await db.doc('users/' + atual).set({ uid: atual, displayName: 'Atual' });
  await torneio.set({ name: 'Torneio concorrente sintético', creatorUid: antigo, memberUids: [antigo] });
  await partida.set({
    createdBy: antigo, status: 'finished',
    players: [{ uid: antigo, slot: 0, team: 1 }, { uid: 'outra-conta', slot: 1, team: 2 }],
    result: { winner: 1, summary: '6 × 0' }
  });
  const dados = { oldUid: antigo, proofIdToken: provaAntiga };
  const fundir = () => chamar('mergePhoneAccount', tokenAtual, dados);
  const falha = await duranteLoteAlvo(torneio, () => perfil.delete(), fundir);
  ok(falha.status === 400 && /Os perfis mudaram/.test(falha.body.error),
    'a leitura final recusa o perfil removido pelo fixture antes da amizade');
  ok(!(await perfil.get()).exists, 'o cache de amizade não recriou o perfil removido');
  // Comportamento observado, pendência de lifecycle (amizade-lock.js:217 e :264–272).
  for (const uid of [antigo, atual]) {
    const lock = await db.doc('userLifecycle/' + uid).get();
    eq([lock.get('estado'), lock.get('operationId')], ['active', null],
      'a tentativa sintética soltou o lease de ' + uid);
  }
  const simulado = await chamar('mergePhoneAccount', tokenAtual, { ...dados, dryRun: true });
  const repetido = await fundir();
  for (const tentativa of [simulado, repetido]) {
    ok(tentativa.status === 400 && /ainda tem partidas vinculadas e está sem perfil/.test(tentativa.body.error),
      'guard do ramo sem perfil rejeita transferência em simulação e execução');
  }
  eq((await admin.auth().getUser(antigo)).phoneNumber, telefone, 'telefone original permanece no Auth');
  eq((await admin.auth().getUser(atual)).phoneNumber, undefined, 'a outra conta não recebeu número');
  eq((await partida.get()).get('createdBy'), antigo, 'nenhuma chamada transferiu a partida');
  eq((await partida.get()).get('result.summary'), '6 × 0', 'placar sobreviveu');
}

async function testarConfirmacaoSemPartidas() {
  console.log("\n── mergePhoneAccount: zero partidas e falha depois da confirmação ──");
  const antigo = "telefone-sem-partidas-antigo";
  const atual = "telefone-sem-partidas-atual";
  const provaAntiga = await criarConta(antigo, "telefone-sem-partidas-antigo@teste.local");
  const tokenAtual = await criarConta(atual, "telefone-sem-partidas-atual@teste.local");
  const perfil = db.doc("users/" + antigo);
  const perfilAtual = db.doc("users/" + atual);
  const dados = { oldUid: antigo, proofIdToken: provaAntiga };
  await perfil.set({ _socialProjetadoEm: "data", friends: [] });
  const somenteProjecao = await chamar("mergePhoneAccount", tokenAtual, dados);
  ok(somenteProjecao.status === 400 && /sem perfil/.test(somenteProjecao.body.error),
    "perfil composto só pela projeção social é recusado antes de migrar");
  ok(!(await perfilAtual.get()).exists, "a recusa antecipada não criou o perfil sobrevivente");
  await perfil.set({ uid: antigo, displayName: "Conta sem partidas" });

  const logOriginal = console.log;
  let resumoDaConfirmacao;
  const prefixo = "[mergePhoneAccount] DONE ";
  console.log = (mensagem, ...args) => {
    if (typeof mensagem === "string" && mensagem.startsWith(prefixo)) {
      resumoDaConfirmacao = JSON.parse(mensagem.slice(prefixo.length));
      throw new Error("resposta sintética perdida depois da confirmação");
    }
    return logOriginal.call(console, mensagem, ...args);
  };
  let falhaNaResposta;
  try {
    falhaNaResposta = await chamar("mergePhoneAccount", tokenAtual, dados);
  } finally {
    console.log = logOriginal;
  }
  ok(falhaNaResposta.status === 500 && /resposta sintética perdida/.test(falhaNaResposta.body.error),
    "o teste interrompeu apenas a resposta depois da confirmação");
  eq(resumoDaConfirmacao?.casualMatches, 0, "a confirmação contou zero partidas");
  const antesDoRetry = await perfil.get();
  eq(antesDoRetry.get("mergedInto"), atual, "a marca é gravada mesmo sem partidas");
  ok((await perfilAtual.get()).exists, "o caminho completo criou o perfil sobrevivente");
  const lockAntigo = await db.doc("userLifecycle/" + antigo).get();
  eq([lockAntigo.get("estado"), lockAntigo.get("operationId")], ["merged", null],
    "uma resposta perdida não desfaz a confirmação terminal");
  const retry = await chamar("mergePhoneAccount", tokenAtual, dados);
  eq(retry.status, 409, "retry após a marca é barrado pela trava terminal");
  eq((await perfil.get()).get("mergedAt"), antesDoRetry.get("mergedAt"), "retry não regrava a marca");
}

async function testarProjecaoPadrao() {
  const { amizadeNoMerge } = require("./amizade-lifecycle");
  const antigo = "telefone-controle-projecao-antigo";
  const atual = "telefone-controle-projecao-atual";
  await db.doc("users/" + atual).set({ uid: atual, displayName: "Controle de projeção" });
  await amizadeNoMerge(db, antigo, atual);
  ok(Boolean((await db.doc("users/" + antigo).get()).get("_socialProjetadoEm")),
    "rotas sem a opção nova continuam criando a projeção mínima padrão");
}

const fonteDe = async (uid) => ((await db.collection("users").doc(uid).get()).data() || {}).skillBySportSource;
const catDe = async (uid) => ((await db.collection("users").doc(uid).get()).data() || {}).skillBySport;

(async function main() {
  console.log("\n── updateOwnProfile: a pessoa muda a PRÓPRIA categoria ──");
  const dono = "marca-dono";
  const tokenDono = await criarConta(dono, "dono@teste.local");
  await db.collection("users").doc(dono).set({
    displayName: "Dono da Marca", uid: dono,
    skillBySport: { "Beach Tennis": "B", "Tênis": "3ª" },
    skillBySportSource: { "Beach Tennis": "letzplay", "Tênis": "letzplay" },
  });

  let r = await chamar("updateOwnProfile", tokenDono, {
    profile: { skillBySport: { "Beach Tennis": "A", "Tênis": "3ª" } },
  });
  ok(r.status === 200, "porta respondeu 200 (" + r.status + " " + JSON.stringify(r.body).slice(0, 160) + ")");
  eq(await catDe(dono), { "Beach Tennis": "A", "Tênis": "3ª" }, "a categoria nova está gravada");
  eq(await fonteDe(dono), { "Tênis": "letzplay" },
    "categoria ALTERADA perde a marca; a modalidade intocada CONSERVA");

  r = await chamar("updateOwnProfile", tokenDono, { profile: { skillBySport: { "Tênis": "3ª" } } });
  ok(r.status === 200, "remoção respondeu 200");
  eq(await catDe(dono), { "Tênis": "3ª" }, "Beach Tennis saiu do mapa de categorias");
  eq(await fonteDe(dono), { "Tênis": "letzplay" }, "REMOVER a modalidade apaga só a marca dela");

  /* ⚰️ O CENÁRIO DE `setParticipantsProfile` SAIU EM 23/set/2026, junto com a porta. Ela gravava
   * categoria no perfil global de qualquer conta sem conferir o torneio; foi apagada do projeto.
   * Quem faz esse trabalho é `applyEnrollmentAssignments` (autodraw), coberta no teste de lá.
   * ⛔ Manter o cenário aqui reprovaria o `test:emu:fn` pedindo a porta de volta. */

  console.log("\n── completeOwnEligibilityProfile: marca ÓRFÃ + modalidade ausente ──");
  const eleg = "marca-eleg";
  const tokenEleg = await criarConta(eleg, "eleg@teste.local");
  await db.collection("users").doc(eleg).set({
    displayName: "Elegível", uid: eleg,
    skillBySport: { "Tênis": "3ª" },
    skillBySportSource: { "Beach Tennis": "letzplay", "Tênis": "letzplay" },
  });

  r = await chamar("completeOwnEligibilityProfile", tokenEleg, {
    eligibility: { skillBySport: { "Beach Tennis": "A" } },
  });
  ok(r.status === 200, "elegibilidade respondeu 200 (" + JSON.stringify(r.body).slice(0, 160) + ")");
  eq(await catDe(eleg), { "Tênis": "3ª", "Beach Tennis": "A" }, "a modalidade ausente foi acrescentada");
  eq(await fonteDe(eleg), { "Tênis": "letzplay" },
    "completar a categoria limpa a marca ÓRFÃ dela e preserva a da outra modalidade");

  console.log("\n── mergePhoneAccount: fusão BEM-SUCEDIDA de dois perfis ──");
  /* ⛔ ESTE CENÁRIO MORA AQUI, e não no `tests/amizade/merge-phone-prova.test.js`, que é o
   * arquivo natural dele: lá a chamada roda DENTRO do emulador de Functions, e o caminho
   * bem-sucedido morre em `admin.firestore.FieldValue` (medido; a medida está registrada
   * naquele arquivo). Aqui o índice está carregado num processo normal, com admin de
   * verdade — e é o MESMO código publicado.
   *
   * ⛔ E ele achou defeito MEU: esta porta grava por `set(..., {merge:true})`, cujo merge é
   * PROFUNDO — funde o mapa chave a chave. Gravar só o mapa calculado deixava VIVA a marca
   * que a fusão tinha acabado de apagar. Por isso as chaves que saem vão como `delete()`.
   * As seis modalidades cobrem os seis casos, iguais aos do merge por e-mail. */
  const fone = "+5511955550001";
  const velha = "marca-fusao-velha";
  await criarConta(velha, "velha@teste.local");
  await admin.auth().updateUser(velha, { phoneNumber: fone });
  const novoUid = "marca-fusao-nova";
  const tokenNovo = await criarConta(novoUid, "nova@teste.local");
  await db.collection("users").doc(novoUid).set({
    displayName: "Conta Nova", email: "nova@teste.local", uid: novoUid,
    skillBySport: { "Beach Tennis": "A", "Tênis": "3ª", "Padel": "C", "Futevôlei": "E" },
    skillBySportSource: { "Beach Tennis": "letzplay", "Padel": "letzplay", "Vôlei": "letzplay" },
  });
  await db.collection("users").doc(velha).set({
    displayName: "Conta Velha", email: "velha@teste.local", uid: velha, phone: fone,
    skillBySport: { "Tênis": "4ª", "Squash": "D", "Padel": "C", "Futevôlei": "E" },
    skillBySportSource: { "Tênis": "letzplay", "Squash": "letzplay", "Futevôlei": "letzplay" },
  });
  await db.doc("_meta/amizadeMigration").set({ fase: "live", maintenance: false });

  /* A prova de posse do número é um ID token DA CONTA VELHA, emitido pelo emulador. */
  const provaVelha = await criarTokenDe(velha, "velha@teste.local");
  const partidas = db.collection("casualMatches");
  const jogoValido = partidas.doc("marca-fusao-casual-valida");
  const jogoEmConflito = partidas.doc("marca-fusao-casual-conflito");
  const placar = { winner: 1, summary: "6 × 3" };
  const primeiraVaga = { uid: velha, slot: 0, name: "Alex", team: 1 };
  const vagaAdversaria = { uid: "terceira-conta-emulada", slot: 1, name: "Alex", team: 2 };
  const jogoOriginal = { createdBy: velha, status: "finished", players: [primeiraVaga, vagaAdversaria], result: placar, finishedAt:"2026-12-25T18:00:00.000Z" };
  await jogoValido.set(jogoOriginal);
  const hisId="casual_"+jogoValido.id;
  const historicoVelho=db.doc("users/"+velha+"/matchHistory/"+hisId);
  const historicoNovo=db.doc("users/"+novoUid+"/matchHistory/"+hisId);
  const materializado=await chamar("materializeOwnCasualMatchHistory", provaVelha, {casualMatchId:jogoValido.id});
  ok(materializado.status===200 && (await historicoVelho.get()).get("playerUids")?.includes(velha),
    "histórico de telefone foi materializado antes da fusão");
  const salaArquivada=partidas.doc("marca-fusao-casual-arquivada");
  await salaArquivada.set({ ...jogoOriginal, finishedAt:"2026-10-01T18:00:00.000Z" });
  const arquivoConfirmado=await chamar("materializeOwnCasualMatchHistory", provaVelha, {casualMatchId:salaArquivada.id});
  ok(arquivoConfirmado.status===200, "o histórico arquivado foi confirmado antes de remover a sala de teste");
  await salaArquivada.delete();
  const idArquivoInvalido="casual_marca-fusao-arquivo-invalidado";
  const arquivoInvalidoAntes=db.doc("users/"+velha+"/matchHistory/"+idArquivoInvalido);
  const arquivoInvalidoDepois=db.doc("users/"+novoUid+"/matchHistory/"+idArquivoInvalido);
  const arquivoConfirmadoAnterior=(await db.doc("users/"+velha+"/matchHistory/casual_"+salaArquivada.id).get()).data();
  await arquivoInvalidoAntes.set({ ...arquivoConfirmadoAnterior, matchId:idArquivoInvalido, scoreSummary:"" });
  await jogoEmConflito.set({ ...jogoOriginal, players: [primeiraVaga, { ...vagaAdversaria, uid: novoUid }] });

  let simulacao = await chamar("mergePhoneAccount", tokenNovo, { oldUid: velha, proofIdToken: provaVelha, dryRun: true });
  ok(simulacao.status === 400 && /lados opostos/.test(simulacao.body.error), "simulação acusa as contas adversárias");
  const recusada = await chamar("mergePhoneAccount", tokenNovo, { oldUid: velha, proofIdToken: provaVelha });
  ok(recusada.status === 400 && /lados opostos/.test(recusada.body.error), "fusão recusa as contas adversárias antes de gravar");
  eq((await jogoValido.get()).get("players").map(jogador => jogador.uid),
    [velha, vagaAdversaria.uid], "recusa preserva a partida válida da mesma conta");
  eq((await db.collection("users").doc(velha).get()).get("mergedInto"), undefined, "recusa preserva as duas contas");

  ok(!(await historicoNovo.get()).exists, "recusa não materializa histórico na outra conta");
  await jogoEmConflito.delete();
  const cadernoPendente = db.collection("mergeUndo").doc(velha);
  await cadernoPendente.set({ casualPending: { from: velha, to: novoUid, count: 1 } });
  const rotaErrada = await chamar("mergePhoneAccount", tokenNovo, { oldUid: velha, proofIdToken: provaVelha });
  ok(rotaErrada.status === 400 && /Retome a confirmação original/.test(rotaErrada.body.error),
    "telefone preserva o caderno e pede retomada pelo e-mail");
  eq((await jogoValido.get()).get("createdBy"), velha, "a recusa mantém o dono da partida");
  await cadernoPendente.delete();
  simulacao = await chamar("mergePhoneAccount", tokenNovo, { oldUid: velha, proofIdToken: provaVelha, dryRun: true });
  ok(simulacao.status === 200 && simulacao.body.result.casualMatches === 1, "simulação conta uma partida a migrar");
  eq((await jogoValido.get()).get("createdBy"), velha, "simulação mantém o dono original");

  const torneioDaFusao = db.doc("tournaments/telefone-lote-sintetico");
  await torneioDaFusao.set({ name: "Torneio da fusão", creatorUid: velha, memberUids: [velha] });
  const fundir = () => chamar("mergePhoneAccount", tokenNovo, { oldUid: velha, proofIdToken: provaVelha });
  const erroLote = await duranteLoteAlvo(torneioDaFusao, () => {
    throw new Error("falha sintética no lote de torneios");
  }, fundir);
  ok(erroLote.status === 500 && /falha sintética no lote/.test(erroLote.body.error), "o lote falhou antes da confirmação");
  eq((await jogoValido.get()).get("createdBy"), velha, "falha anterior não transfere a partida");
  eq((await db.doc("users/" + velha).get()).get("mergedInto"), undefined, "falha anterior não grava a marca");
  eq((await torneioDaFusao.get()).get("creatorUid"), velha, "lote rejeitado não transfere o torneio");

  const { pairId, parOrdenado } = require("./amizade-authority-core");
  const terceiro = "amizade-controle-telefone";
  await db.doc("users/" + terceiro).set({ uid: terceiro, displayName: "Amigo de controle" });
  const relacaoAnterior = db.doc("friendships/" + pairId(velha, terceiro));
  const relacaoNova = db.doc("friendships/" + pairId(novoUid, terceiro));
  await relacaoAnterior.set({
    ...parOrdenado(velha, terceiro), status: "accepted", requestedBy: velha,
    createdAt: "2026-12-01T12:00:00Z", acceptedAt: "2026-12-02T12:00:00Z"
  });
  const erroAmizade = await duranteLoteAlvo(relacaoNova, () => {
    throw new Error("falha sintética no lote de amizade");
  }, fundir);
  ok(erroAmizade.status === 500 && /falha sintética no lote de amizade/.test(erroAmizade.body.error),
    "a falha de amizade ocorreu depois do torneio e antes da transação final");
  eq((await torneioDaFusao.get()).get("memberUids"), [novoUid], "torneio já transferido mantém um único UID");
  ok((await relacaoAnterior.get()).exists && !(await relacaoNova.get()).exists,
    "lote de amizade rejeitado preserva exatamente a relação original");
  eq((await jogoValido.get()).get("createdBy"), velha, "falha na amizade não transfere a partida");
  eq((await db.doc("users/" + velha).get()).get("mergedInto"), undefined, "falha na amizade não antecipa a marca");

  const torneioDoConflito = db.doc("tournaments/telefone-conflito-sintetico");
  await torneioDoConflito.set({ name: "Torneio do conflito", creatorUid: velha, memberUids: [velha] });
  let conflitoInserido = false;
  const erroFinal = await duranteLoteAlvo(torneioDoConflito, async () => {
    await jogoEmConflito.set({ ...jogoOriginal, players: [primeiraVaga, { ...vagaAdversaria, uid: novoUid }] });
    conflitoInserido = true;
  }, fundir);
  ok(conflitoInserido && erroFinal.status === 400 && /lados opostos/.test(erroFinal.body.error),
    "a transação final revalida conflito inserido depois da análise");
  eq((await jogoValido.get()).get("createdBy"), velha, "conflito final preserva a partida válida");
  eq((await db.doc("users/" + velha).get()).get("mergedInto"), undefined, "conflito final preserva o perfil antigo");
  await jogoEmConflito.delete();

  const torneioDoLimite = db.doc("tournaments/telefone-limite-sintetico");
  await torneioDoLimite.set({ name: "Torneio do limite", creatorUid: velha, memberUids: [velha] });
  const extras = Array.from({ length: 499 }, (_, i) => partidas.doc("telefone-limite-sintetico-" + i));
  try {
    const porCapacidade = await duranteLoteAlvo(torneioDoLimite, async () => {
      const gravacao = db.batch();
      for (const ref of extras) gravacao.set(ref, jogoOriginal);
      await gravacao.commit();
    }, fundir);
    ok(porCapacidade.status === 429, "crescimento após a análise recusa a transação inteira por capacidade");
    eq((await jogoValido.get()).get("createdBy"), velha, "a partida permanece na origem após o limite");
    eq((await db.doc("users/" + velha).get()).get("mergedInto"), undefined, "limite não grava a marca");
  } finally {
    const limpeza = db.batch();
    for (const ref of extras) limpeza.delete(ref);
    await limpeza.commit();
  }

  r = await fundir();
  ok(r.status === 200 && r.body.result.casualMatches === 1,
    "retry conclui com uma partida na contagem (" + JSON.stringify(r.body).slice(0, 200) + ")");
  eq((await torneioDaFusao.get()).get("memberUids"), [novoUid], "retry não duplica inscrições do torneio");
  eq((await torneioDoConflito.get()).get("memberUids"), [novoUid], "torneio do conflito também migrou uma vez");
  ok(!(await relacaoAnterior.get()).exists && (await relacaoNova.get()).get("status") === "accepted",
    "retry conserva uma única relação canônica para o sobrevivente");
  eq((await db.doc("users/" + velha).get()).get("mergedInto"), novoUid, "partida e marca foram confirmadas");
  eq((await db.doc("userLifecycle/" + velha).get()).get("estado"), "merged", "o UID antigo se tornou terminal");
  const jogoMigrado = (await jogoValido.get()).data();
  eq(jogoMigrado.players.map(jogador => [jogador.uid, jogador.slot, jogador.team]),
    [[novoUid, 0, 1], [vagaAdversaria.uid, 1, 2]], "migra somente a vaga comprovada, com homônimos");
  eq(jogoMigrado.createdBy, novoUid, "migra a referência real do dono");
  eq(jogoMigrado.result.summary, placar.summary, "preserva o placar gravado");
  const historicoNaContaAtual=await historicoNovo.get();
  const uidsNoHistorico=historicoNaContaAtual.get("playerUids") || [];
  ok(uidsNoHistorico.includes(novoUid) && !uidsNoHistorico.includes(velha) &&
    historicoNaContaAtual.get("scoreSummary")===placar.summary,
    "o histórico materializado fica visível à conta sobrevivente na fusão por telefone");
  const arquivoNaContaNova=(await db.doc("users/"+novoUid+"/matchHistory/casual_"+salaArquivada.id).get()).data();
  ok(arquivoNaContaNova?.playerUids?.includes(novoUid) &&
    arquivoNaContaNova.finishedAt==="2026-10-01T18:00:00.000Z" &&
    arquivoNaContaNova.scoreSummary===placar.summary,
    "o telefone preserva a partida arquivada com data, placar e identidade atual");
  ok((await arquivoInvalidoAntes.get()).exists && !(await arquivoInvalidoDepois.get()).exists,
    "arquivo sem placar fica preservado na origem e fora do histórico do sobrevivente");

  const fCat = await catDe(novoUid), fFonte = await fonteDe(novoUid);
  eq(Object.keys(fCat || {}).sort(), ["Beach Tennis", "Futevôlei", "Padel", "Squash", "Tênis"],
    "as categorias das duas contas estão no sobrevivente");
  ok(fCat && fCat["Tênis"] === "3ª", "em conflito, a categoria do sobrevivente vence (3ª, não 4ª)");
  eq(fFonte, { "Beach Tennis": "letzplay", "Padel": "letzplay", "Squash": "letzplay" },
    "⭐ marca conservada/viajada/apagada exatamente como manda a regra — e ÓRFÃ (Vôlei) some de verdade");

  await testarRecusaAoPerderPerfil();
  await testarConfirmacaoSemPartidas();
  await testarProjecaoPadrao();

  console.log("\n── ATAQUE PONTA A PONTA: scan plantado NÃO alcança o perfil ──");
  /* ⛔ ESTE É O CENÁRIO QUE VALE, e ele tem de atravessar as FRONTEIRAS REAIS. Operar o Firestore
   * pelo Admin SDK aqui seria tautologia: o Admin IGNORA Rules, então plantar por ali não provaria
   * que a conta B consegue plantar, e não chamar a porta pelo HTTP não provaria que ela saiu.
   * Então: B planta com o TOKEN DELE, por PATCH na API do Firestore; e a porta é chamada por HTTP. */
  const vitima = "marca-vitima", atacante = "marca-atacante";
  const tokenVitima = await criarConta(vitima, "vitima@teste.local");
  const tokenAtacante = await criarConta(atacante, "atacante@teste.local");
  await db.collection("tournaments").doc("marca-torneio-atacante").set({
    name: "Torneio do atacante", creatorUid: atacante, adminUids: [], memberUids: [atacante],
  });
  await db.collection("users").doc(vitima).set({
    displayName: "Vítima", uid: vitima,
    skillBySport: { "Beach Tennis": "D" }, gender: "feminino",
  });
  await db.collection("users").doc(vitima).collection("letzplay").doc("import")
    .set({ games: [{ id: "g1" }], gamesTotal: 1 });

  /* ⛔ RETRATO ANTES DO PLANTIO. Depois seria tarde: se alguma escrita reagisse ao scan, o retrato
   * tardio viraria a nova base e o teste passaria por cima do estrago. */
  const retrato = async () => {
    const u = (await db.collection("users").doc(vitima).get()).data() || {};
    const imp = (await db.collection("users").doc(vitima).collection("letzplay").doc("import").get());
    return JSON.stringify({
      skillBySport: u.skillBySport || null, skillBySportSource: u.skillBySportSource || null,
      gender: u.gender || null, letzplayHandle: u.letzplayHandle || null,
      letzplayImport: u.letzplayImport || null, letzplayAppliedBy: u.letzplayAppliedBy || null,
      import: imp.exists ? imp.data() : null,
    });
  };
  const antesDoAtaque = await retrato();

  const FS = "http://" + (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080")
    + "/v1/projects/" + PROJECT + "/databases/(default)/documents/letzplayScans/" + vitima;
  const plantio = await fetch(FS, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + tokenAtacante },
    body: JSON.stringify({ fields: {
      handle: { stringValue: "atleta-forjado" },
      scannedBy: { stringValue: atacante },
      scannedAt: { stringValue: new Date().toISOString() },
      tournamentId: { stringValue: "marca-torneio-atacante" },
      scan: { mapValue: { fields: {
        gender: { stringValue: "masculino" },
        skill: { stringValue: "A" },
        profileSkill: { stringValue: "A" },
      } } },
    } }),
  });
  /* O payload cruza o gate antigo de assinatura + torneio próprio; só o
   * fechamento da escrita global deve recusá-lo. */
  ok(plantio.status === 403, "a conta B NÃO planta scan global no nome de A ("
    + plantio.status + ")");

  /* A porta que aplicava o scan não existe mais: a chamada tem de falhar com NOT FOUND — e não
   * "qualquer coisa diferente de 200", que passaria até por erro de rede. */
  const tentativa = await fetch(FN + "applyLetzplayScans", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + tokenVitima },
    body: JSON.stringify({ data: { tournamentId: "marca-t1", uids: [vitima] } }),
  });
  ok(tentativa.status === 404, "⛔ a porta que aplicava o scan NÃO existe mais (esperado 404, veio "
    + tentativa.status + ")");

  ok((await retrato()) === antesDoAtaque,
    "⛔⛔ e o perfil e o histórico da vítima ficaram BYTE A BYTE iguais depois do scan plantado");

  console.log("\n── sem token não passa (a porta é autenticada de verdade) ──");
  const semToken = await fetch(FN + "updateOwnProfile", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: { profile: { skillBySport: { "Tênis": "4ª" } } } }),
  });
  ok(semToken.status !== 200, "chamada sem ID token é recusada (" + semToken.status + ")");
  eq(await catDe(dono), { "Tênis": "3ª" }, "e não mexeu em perfil nenhum");

  if (fail) { console.error("\n❌ reconciliação da marca (principal): " + pass + " ok, " + fail + " falharam"); process.exit(1); }
  console.log("\n✅ reconciliação da marca (principal): " + pass + " ok");
})().catch((e) => { console.error("❌ erro no teste:", e && e.stack || e); process.exit(1); });
