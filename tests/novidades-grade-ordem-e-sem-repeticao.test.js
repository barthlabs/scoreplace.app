/* 📣 NOVIDADES NO SEU TORNEIO — grade, ordem e sem repetição
 *   node tests/novidades-grade-ordem-e-sem-repeticao.test.js
 *
 * RELATO DO DONO (14/ago/2026, com dois prints da tela inicial):
 *   1. "as novidades no seu torneio devem seguir o mesmo dos seus ultimos resultados.
 *       se cabe 1 jogo na largura da tela é 1 jogo, se cabem 3 sao 3."
 *   2. "o que deve aparecer é sempre o ultimo lancamento acima de todos SEM REPETIÇÕES."
 *   3. "já tem novos lancamentos de hoje que deveriam aparecer acima dos de ontem e não
 *       estão aparecendo."
 *   4. (vendo a chave, logo depois) "cadê o placar do tie-break no 5-6?"
 *
 * O QUE A MEDIÇÃO EM PRODUÇÃO MOSTROU (Firestore REST, 14/ago 18:05Z) — as três queixas
 * tinham causas DIFERENTES, e nenhuma era a que o sintoma sugeria:
 *
 * (1) GRADE: os cards da seção eram empilhados um por linha (`margin-bottom`), enquanto a
 *     seção vizinha "Seus últimos resultados" usa a mesma grade `repeat(auto-fit,minmax(280px,1fr))`.
 *     Mesmo conteúdo, duas larguras. O colapso agravava: os "anteriores" viviam num
 *     `<div id="novidades-body">`, e um wrapper no meio QUEBRA qualquer grade.
 *
 * (2) REPETIÇÃO: não era o mesmo jogo duas vezes — era o torneio duas vezes. O SANDBOX
 *     `(SB) Confra` é um CLONE do Confra: os MESMOS 6 resultados e os MESMOS ids de match.
 *     Cada jogo entrava duas vezes; em "Seus últimos resultados" (corta em 3) a cópia ainda
 *     ROUBAVA uma das três vagas — o print mostra 2 jogos reais + 1 clone. E como o card da
 *     chave usa `id="card-<m.id>"`, o clone punha o MESMO id duas vezes no DOM.
 *
 * (3) ORDEM: a ordenação sempre esteve certa. O que faltava eram os jogos. Os ÚNICOS
 *     lançamentos daquele dia na base INTEIRA eram 3 jogos do R1 Grupo T do Confra, lançados
 *     pela Elide às 12:43, 14:58 e 15:00 (BRT) — todos em `pendingResult`, sem `winner`. A
 *     seção exigia `m.winner`, então ignorava justamente o que acabara de acontecer e o topo
 *     mostrava um jogo de "há 18h". Placar lançado só ganha `winner` quando o outro lado
 *     confirma — o que pode levar horas.
 *
 * INVARIANTES CONGELADOS AQUI:
 *   A. a grade é a MESMA de "Seus últimos resultados" (régua lida do próprio fonte — se uma
 *      mudar sem a outra, fica vermelho) e TODOS os cards são irmãos diretos dela;
 *   B. sandbox não entra nos feeds; nenhum id de card se repete no HTML;
 *   C. lançamento pendente entra, com o carimbo do `proposedAt`, ACIMA do confirmado de
 *      ontem — e marcado como pendente, nunca como placar final;
 *   D. o feed é SOMENTE LEITURA: zero <button> (o `canEnterResult=false` NÃO bastava — os
 *      botões de pendência/disputa/W.O. têm gate próprio por PAPEL, então o organizador via
 *      "✏️ Editar" num card fora da chave);
 *   E. o placar PENDENTE mostra o subplacar do tie-break, pelo MESMO formatador do decidido.
 *
 * (4) TIE-BREAK: o card pendente montava o placar à mão (`_pr.sets.map(s => s.gamesP1)`) e
 *     descartava `s.tiebreak`, então 5×6 no tie-break saía "5" e "6" secos. MEDIDO no doc:
 *     o pendente do R1 Grupo T • Jogo 2 traz `tiebreak:{pointsP1:4,pointsP2:7}` — o dado
 *     sempre esteve lá. O card DECIDIDO nunca teve o problema porque passa por
 *     `formatSetScores` → `window._formatSetForPlayer`. Agora o pendente passa também.
 *
 * CONTROLE: contra a 1.8.66 (o código anterior a este fix) esta suíte acusa 20 falhas —
 * as quatro do relato entre elas (A2/A3 grade, B3/B5 repetição, C1/C2 lançamento de hoje,
 * C10-C12 tie-break). Conferido rodando o arquivo com os dois arquivos em `git stash`.
 */
const fs = require('fs');
const path = require('path');
const H = require('./render-harness');   // store.js + bracket.js REAIS (renderMatchCard, _isSandboxRef)
const W = H.sandbox;

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0; const fails = [];
function ok(c, m) { if (c) pass++; else { fail++; fails.push(m); } }

// Relativos ao AGORA: o rótulo "há X" é calculado contra `Date.now()`, então datas fixas
// envelheceriam o fixture e o teste passaria a medir outra coisa a cada dia.
const AGORA = Date.now();
const HOJE = AGORA;                        // instante do print (14/ago 15:00 BRT)
const ONTEM_TARDE = AGORA - 18 * 3600000;  // o "há 18h" do print
const ONTEM_CEDO = AGORA - 25 * 3600000;   // o "ontem" do print

// ═══════════════════════════════════════════════════════════════════════════
// Fixture: a FORMA medida no doc real do Confra (Pontos Corridos · Rei/Rainha,
// jogos em rounds[0].matches, `resultAt` em ms, pendência em `pendingResult`).
// ═══════════════════════════════════════════════════════════════════════════
function jogo(id, label, a1, a2, b1, b2, extra) {
  return Object.assign({
    id: id, label: label, isMonarch: true, round: 0,
    p1: a1 + ' / ' + a2, p2: b1 + ' / ' + b2,
    team1: [a1, a2], team2: [b1, b2],
    team1Uids: /^(m-Q1|m-Z1)$/.test(id) ? ['u-rb'] : [],
    team2Uids: /^m-Q[23]$/.test(id) ? ['u-rb'] : []
  }, extra || {});
}
function confirmado(sc1, sc2, at) {
  return { scoreP1: sc1, scoreP2: sc2, resultAt: at, winner: null }; // winner preenchido abaixo
}

function confra() {
  const ms = [
    // — jogos de OUTRAS pessoas, CONFIRMADOS ontem (as "novidades" que já apareciam)
    jogo('m-S1', 'R1 Grupo S • Jogo 1', 'Vanessa Bianchini', 'Bruna Arilla', 'Luciana Marinho', 'Adriana Zalaf',
      { scoreP1: 6, scoreP2: 3, resultAt: ONTEM_TARDE, winner: 'Vanessa Bianchini / Bruna Arilla' }),
    jogo('m-S2', 'R1 Grupo S • Jogo 2', 'Vanessa Bianchini', 'Luciana Marinho', 'Bruna Arilla', 'Adriana Zalaf',
      { scoreP1: 5, scoreP2: 6, resultAt: ONTEM_CEDO, winner: 'Bruna Arilla / Adriana Zalaf' }),
    // O mesmo grupo volta a ter jogo depois de outro grupo. Esta é a forma que expõe
    // agrupamento global: ele reordenava S(novo), T(segundo), S(antigo) em S,S,T.
    // O ISO é a forma gravada pelos subdocs de resultado.
    jogo('m-S3', 'R1 Grupo S • Jogo 3', 'Vanessa Bianchini', 'Adriana Zalaf', 'Bruna Arilla', 'Luciana Marinho',
      { scoreP1: 6, scoreP2: 2, resultAt: new Date(HOJE - 60000).toISOString(), winner: 'Vanessa Bianchini / Adriana Zalaf' }),
    // O placar pode chegar antes do vencedor (caso real do J122: dois sets gravados,
    // STB pendente). Ainda é novidade e usa updatedAt do documento results.
    jogo('m-U1', 'R1 Grupo U • Jogo 1', 'Nei Almeida', 'Monica Rossi', 'Renata Cecchini', 'Erika Benedet',
      { sets: [{ gamesP1: 6, gamesP2: 4 }, { gamesP1: 5, gamesP2: 7 }], resultAt: new Date(HOJE - 30000).toISOString() }),
    // — jogo de OUTRAS pessoas LANÇADO HOJE, aguardando confirmação (o que sumia).
    // O payload é o do R1 Grupo T • Jogo 2 REAL (medido no doc em 14/ago 17:58Z): 5×6
    // decidido no TIE-BREAK 4×7, com `useSets` e o TB dentro de `sets[0].tiebreak`.
    jogo('m-T1', 'R1 Grupo T • Jogo 1', 'Luiza Ruic', 'Lucely Lustre', 'Elide Luccas', 'Moreno', {
      pendingResult: {
        scoreP1: 5, scoreP2: 6, tbP1: 4, tbP2: 7, winner: 'Elide Luccas / Moreno',
        draw: false, kind: 'inline', useSets: true, isFixedSet: false, isTiebreakEntry: true,
        sets: [{ gamesP1: 5, gamesP2: 6, tiebreak: { pointsP1: 4, pointsP2: 7 } }],
        setsWonP1: 0, setsWonP2: 1, proposedByName: 'Elide Luccas',
        proposedBy: 'u-elide', proposedByEmail: 'elide@x.com', proposedAt: HOJE - 5 * 60000
      }
    }),
    // — jogos MEUS, confirmados ontem (vão pra "Seus últimos resultados", não pras Novidades)
    jogo('m-Q1', 'R1 Grupo Q • Jogo 1', 'Erika de Paula', 'Rodrigo Barth', 'Livia Morais', 'Loraine Soares',
      { scoreP1: 6, scoreP2: 5, resultAt: ONTEM_TARDE - 3600000, winner: 'Erika de Paula / Rodrigo Barth' }),
    jogo('m-Q2', 'R1 Grupo Q • Jogo 2', 'Erika de Paula', 'Loraine Soares', 'Livia Morais', 'Rodrigo Barth',
      { scoreP1: 6, scoreP2: 3, resultAt: ONTEM_TARDE - 7200000, winner: 'Erika de Paula / Loraine Soares' }),
    jogo('m-Q3', 'R1 Grupo Q • Jogo 3', 'Erika de Paula', 'Livia Morais', 'Loraine Soares', 'Rodrigo Barth',
      { scoreP1: 1, scoreP2: 0, resultAt: ONTEM_TARDE - 10800000, winner: 'Erika de Paula / Livia Morais' })
  ];
  return {
    id: 'tour_confra', name: 'Confra BT Alta da Clínica 2026', format: 'Liga',
    ligaRoundFormat: 'rei_rainha', status: 'active', sport: 'Beach Tennis',
    resultEntry: 'players', creatorUid: 'u-rb',   // o dono É o organizador (o papel que soltava os botões)
    participants: [{ uid: 'u-rb', displayName: 'Rodrigo Barth' }],
    rounds: [{ matches: ms }]
  };
}

// O SB é clonado por cópia profunda do original — MESMOS ids de match (é o que gera a repetição).
function sandboxDe(t) {
  const c = JSON.parse(JSON.stringify(t));
  c.id = t.id + '_sb';
  c.name = '(SB) ' + t.name;
  c.isSandbox = true;
  c.sandboxOf = t.id;
  return c;
}

// ═══════════════════════════════════════════════════════════════════════════
// Roda o _buildMyResultsHtml REAL, extraído do dashboard.js (não uma réplica).
// Ele é interno ao renderDashboard, então `participacoes` entra por parâmetro.
// ═══════════════════════════════════════════════════════════════════════════
const SRC = fs.readFileSync(path.join(ROOT, 'js', 'views', 'dashboard.js'), 'utf8');
H.installDashboardNextHelpers(W, SRC);

/* ⚠️ A pílula "ver mais/ver menos" foi IÇADA pra fora de `renderDashboard` (26/ago) — presa
 * lá dentro, ela só existia depois de a dashboard renderizar, e quem abria um TORNEIO
 * direto ficava sem botão. Este harness recorta o corpo de `renderDashboard`, então o
 * recorte deixou de conter a definição. Pegamos a REAL do fonte — stub falsificaria o
 * teste, que afirma a marcação dela. Ver tests/pilula-ver-mais.js. */
W._verMaisTag = require('./pilula-ver-mais.js')(SRC);

function extraiBuildMyResults(src) {
  const i = src.indexOf('function _buildMyResultsHtml() {');
  if (i < 0) throw new Error('_buildMyResultsHtml não encontrada em dashboard.js');
  const marca = 'return _upHtml + _novHtml + html;';
  const j = src.indexOf(marca, i);
  if (j < 0) throw new Error('fim de _buildMyResultsHtml não encontrado (o return mudou?)');
  return src.slice(i, src.indexOf('}', j + marca.length) + 1);
}

const _store = {};
W.localStorage = W.localStorage || {
  getItem: function (k) { return (k in _store) ? _store[k] : null; },
  setItem: function (k, v) { _store[k] = String(v); },
  removeItem: function (k) { delete _store[k]; }
};

function render(tours, opts) {
  opts = opts || {};
  W.AppStore.tournaments = tours;
  W.AppStore.currentUser = { uid: 'u-rb', displayName: 'Rodrigo Barth', email: 'rb@x.com' };
  W.AppStore.isOrganizer = function (t) { return !!(t && t.creatorUid === 'u-rb'); };
  if (opts.colapsada === false) W.localStorage.setItem('scoreplace_collapse_novidades', '0');
  else W.localStorage.setItem('scoreplace_collapse_novidades', '1');
  const body = extraiBuildMyResults(opts.src || SRC);
  const fn = new Function('window', 'document', 'localStorage', 'participacoes',
    'with (window) { ' + body + ' return _buildMyResultsHtml; }'
  )(W, W.document, W.localStorage, tours);
  const _h = fn();
  // ⭐ 2.0.82 — o extra das novidades passa a nascer só no clique (ordem do dono:
  // "não carregar tudo antes que alguém clicasse no mostrar mais"); ele fica em
  // `window._novExtraPend`. Esta suíte confere ORDEM, AGRUPAMENTO e ausência de
  // repetição do conteúdo COMPLETO — o mesmo que a pessoa vê ao abrir. Então o
  // guardado volta pra DENTRO da seção, na ordem em que foi gerado.
  // ⛔ A seção segue no estado que o teste pediu: o que muda é só QUANDO o
  // conteúdo entra no DOM, nunca qual conteúdo é.
  const _pend = W._novExtraPend || '';
  if (!_pend) return _h;
  const _iMr = _h.indexOf('id="meus-resultados-section"');
  const _iNov = _h.indexOf('id="novidades-section"');
  if (_iMr > _iNov && _iNov >= 0) return _h.slice(0, _iMr) + _pend + _h.slice(_iMr);
  return _h + _pend;
}

function bloco(html, id) {
  const i = html.indexOf('id="' + id + '"');
  if (i < 0) return '';
  return html.slice(i);
}
// ⚠️ A ordem do retorno é `_upHtml + _novHtml + html`, ou seja "Seus últimos resultados"
// vem DEPOIS das Novidades. Recortar até o fim do HTML levaria a seção seguinte junto — e
// asserções sobre "o que NÃO pode estar nas Novidades" passariam a medir a vizinha.
function secaoNovidades(html) {
  const i = html.indexOf('id="novidades-section"');
  if (i < 0) return '';
  const fim = html.indexOf('id="meus-resultados-section"', i);
  return fim > i ? html.slice(i, fim) : html.slice(i);
}
function secaoMeusResultados(html) {
  const i = html.indexOf('id="meus-resultados-section"');
  return i < 0 ? '' : html.slice(i);
}
function contar(s, needle) {
  let n = 0, i = 0;
  while ((i = s.indexOf(needle, i)) !== -1) { n++; i += needle.length; }
  return n;
}

const T = confra();
const SB = sandboxDe(T);
const HTML = render([T, SB]);
const NOV = secaoNovidades(HTML);

ok(NOV.length > 0, 'a seção 📣 Novidades é renderizada');

// ═══════════════════════════════════════════════════════════════════════════
// A. GRADE — "se cabe 1 jogo na largura da tela é 1 jogo, se cabem 3 são 3"
// ═══════════════════════════════════════════════════════════════════════════
// Novidades começa recolhida com um único card visível. Por isso usa `auto-fit`: se só
// uma coluna é necessária, ela ocupa a largura útil; ao abrir os anteriores, as colunas
// adicionais entram quando a largura realmente comportar cards de 280px.
const REGUA_NOVIDADES = 'grid-template-columns:repeat(auto-fit,minmax(280px,1fr))';
const REGUA_RESULTADOS = 'grid-template-columns:repeat(auto-fit,minmax(280px,1fr))';
ok(SRC.indexOf(REGUA_NOVIDADES) !== -1 && SRC.indexOf(REGUA_RESULTADOS) !== -1,
  'A1. Novidades e resultados usam a mesma grade que preenche toda a largura útil');
ok(NOV.indexOf('id="novidades-grid"') !== -1, 'A2. a seção tem a grade #novidades-grid');
const GRID = bloco(NOV, 'novidades-grid');
ok(GRID.indexOf(REGUA_NOVIDADES) !== -1 && GRID.indexOf('data-sp-preview-min="280"') !== -1,
  'A3. Novidades usa auto-fit/minmax(280px,1fr) com a medida explícita da prévia — um card ocupa a linha inteira');
ok(NOV.indexOf('id="novidades-body"') === -1,
  'A4. NÃO existe mais o wrapper #novidades-body — um <div> no meio quebra a grade (os anteriores ficariam noutra grade e o 1º card sozinho numa linha)');
ok(NOV.indexOf('data-nov-collapsed=') !== -1,
  'A5. o colapso é por atributo na seção (esconde do 2º card em diante por CSS), com os cards todos irmãos da MESMA grade');

// Nenhum card carrega empilhamento próprio — o respiro é o gap da grade.
ok(NOV.indexOf('data-nov-card="1" style="margin-bottom') === -1,
  'A6. o card não empilha com margin-bottom próprio (o espaçamento é o gap da grade)');

// ═══════════════════════════════════════════════════════════════════════════
// B. SEM REPETIÇÃO — o sandbox é um clone e duplicava tudo
// ═══════════════════════════════════════════════════════════════════════════
ok(NOV.indexOf('(SB)') === -1, 'B1. torneio sandbox NÃO aparece nas Novidades');
ok(HTML.indexOf('(SB)') === -1, 'B2. torneio sandbox não aparece em NENHUMA das seções (inclusive "Seus últimos resultados")');

// Novidades é agrupada primeiro por TORNEIO e depois por rodada. Isso evita misturar
// rodadas de competições simultâneas e garante que o nome de cada torneio apareça uma vez.
function cabecalhosNov(html, tipo) {
  var out = [], re = new RegExp('data-nov-' + (tipo || 'tournament') + '-head="1"[\\s\\S]*?letter-spacing:2px;[^"]*">([^<]+)<', 'g'), m;
  while ((m = re.exec(html))) out.push(m[1].trim());
  return out;
}
/* O cabeçalho de torneio é único; os cabeçalhos de rodada ficam dentro dele. */
const HEADS = cabecalhosNov(NOV);
const HEADS_ROUND = cabecalhosNov(NOV, 'round');
ok(contar(NOV, 'data-nov-card="1"') === 5,
  'B3. os 5 jogos de outros entram uma vez cada (o clone do sandbox não duplica) — vi ' + contar(NOV, 'data-nov-card="1"'));
ok(HEADS.length === 1 && HEADS[0] === 'Confra BT Alta da Clínica 2026',
  'B4. o nome do torneio aparece uma única vez — vi [' + HEADS.join(' | ') + ']');
ok(HEADS_ROUND.length === 0 && NOV.includes('Grupo S · Rodada 1'),
  'B4b. grupo e rodada ficam no título do próprio jogo');
ok(NOV.indexOf('Novidades nos seus torneios') !== -1,
  'B4c. o título usa o plural porque a seção pode reunir mais de um torneio');

const OUTRO = confra();
OUTRO.id = 'tour_neon';
OUTRO.name = 'Neon Nightmare';
OUTRO.rounds[0].matches = [Object.assign({}, OUTRO.rounds[0].matches[0], {
  id: 'neon-m1', label: 'Rodada 1 · Jogo 3', resultAt: HOJE,
  winner: 'Vanessa Bianchini / Bruna Arilla'
})];
const NOV_MULTI = secaoNovidades(render([T, OUTRO], { colapsada:false }));
const HEADS_MULTI = cabecalhosNov(NOV_MULTI);
ok(HEADS_MULTI.length === 2 && HEADS_MULTI[0] === 'Neon Nightmare' && HEADS_MULTI[1] === 'Confra BT Alta da Clínica 2026',
  'B4d. torneios simultâneos formam blocos separados, ordenados pela novidade mais recente — vi [' + HEADS_MULTI.join(' | ') + ']');

// id de DOM repetido é o que faria _editPendingResult/_approveResult agirem no card errado
const idsCard = (HTML.match(/id="card-[^"]+"/g) || []);
const dupIds = idsCard.filter((v, i) => idsCard.indexOf(v) !== i);
ok(dupIds.length === 0, 'B5. nenhum id="card-..." repetido no HTML — vi: ' + dupIds.join(', '));

// "Seus últimos resultados" corta em 3: o clone não pode roubar vaga de jogo real
const MR = secaoMeusResultados(HTML);
['Jogo 1', 'Jogo 2', 'Jogo 3'].forEach(function (j) {
  ok(contar(MR, 'R1 Grupo Q • ' + j) <= 1, 'B6. "Seus últimos resultados": Grupo Q ' + j + ' não se repete');
});

// A dedup também protege jogo que apareça em duas estruturas do MESMO torneio
// (`_collectAllMatches` concatena t.matches + rounds[] e NÃO deduplica).
const T2 = confra();
T2.matches = [T2.rounds[0].matches[0]];      // o MESMO objeto, também solto em t.matches
const NOV2 = secaoNovidades(render([T2]));
ok(contar(NOV2, 'data-nov-card="1"') === 5,
  'B7. jogo presente em t.matches E dentro da rodada entra 1 vez só (5 cards, não 6) — vi ' + contar(NOV2, 'data-nov-card="1"'));

// ═══════════════════════════════════════════════════════════════════════════
// C. ORDEM — o lançamento de hoje acima do de ontem
// ═══════════════════════════════════════════════════════════════════════════
// ⚠️ SONDAS REVISADAS em v1.8.78 pelo mesmo motivo do bloco B: o grupo agora é cabeçalho
// e o jogo é o rótulo do card. A ORDEM continua sendo a mesma coisa medida — e o
// agrupamento não a afrouxa: os grupos entram na ordem da PRIMEIRA aparição, então o
// grupo do lançamento mais recente continua obrigado a vir primeiro.
ok(NOV.indexOf('Grupo T · Rodada 1') !== -1,
  'C1. O BUG DO RELATO: o lançamento de HOJE (pendente de confirmação) aparece nas Novidades');

const posHoje = NOV.indexOf('id="card-m-S3"');
const posParcial = NOV.indexOf('id="card-m-U1"');
const posSegundo = NOV.indexOf('id="card-m-T1"');
const posOntem = NOV.indexOf('id="card-m-S1"');
ok(posParcial !== -1 && posHoje !== -1 && posSegundo !== -1 && posOntem !== -1 && posParcial < posHoje && posHoje < posSegundo && posSegundo < posOntem,
  'C2. dentro do torneio, cada rodada fica inteira e os blocos seguem a novidade mais recente: U1@' + posParcial + ' < S3@' + posHoje + ' < S1@' + posOntem + ' < T1@' + posSegundo);

/* A ordem continua sendo medida — só que pela POSIÇÃO dos rótulos no HTML, que vale
 * para os dois tipos de cabeçalho. Comparar `HEADS[0]/HEADS[1]` deixou de servir quando o
 * rótulo do grupo de 1 jogo saiu da lista dos compartilhados. */
ok(NOV.indexOf('id="card-m-S3"') < NOV.indexOf('id="card-m-T1"'),
  'C2b. o ISO do resultado mais novo é entendido e sobe S3 para o topo');

// A sonda é o id do card (`id="card-<m.id>"`), que é estável e não depende de rótulo.
const posS1 = NOV.indexOf('id="card-m-S1"');
const posS2 = NOV.indexOf('id="card-m-S2"');
ok(posS1 !== -1 && posS2 !== -1 && posS1 < posS2,
  'C3. dentro do grupo, o mais recente continua no topo (S1@' + posS1 + ' < S2@' + posS2 + ')');
ok(NOV.includes('sp-tournament-news-footer') && NOV.includes('Classificatória'),
  'C3b. o rodapé reúne fase e data');
// ...e ele NÃO é apresentado como placar final
const cardT1 = NOV.slice(posSegundo, posOntem > posSegundo ? posOntem : undefined);
ok(cardT1.indexOf('APROVAÇÃO PENDENTE') !== -1, 'C5. o card de hoje mostra "APROVAÇÃO PENDENTE" — não se passa por resultado final');
ok(cardT1.indexOf('Aguardando aprovação') === -1, 'C6. o status é uma frase única, sem rótulo duplicado');
ok(cardT1.indexOf('Elide Luccas') !== -1, 'C7. o card de hoje diz quem propôs');

// Resultado concluído em Novidades reaproveita a grade solta de "Seus últimos resultados":
// mostra somente os sets jogados, sem reservar o próximo set nem repetir SETS / 1 / 2 / STB.
const torneioResultadoComSets = confra();
torneioResultadoComSets.id = 'tour_confra_resultado_com_sets';
torneioResultadoComSets.scoring = { type: 'sets', setsToWin: 2, gamesPerSet: 6, tiebreakEnabled: true, superTiebreak: true };
W.AppStore.tournaments = [torneioResultadoComSets];
const resultadoComDoisSets = torneioResultadoComSets.rounds[0].matches.find(m => m.id === 'm-S1');
resultadoComDoisSets.sets = [{ gamesP1: 6, gamesP2: 3 }, { gamesP1: 6, gamesP2: 4 }];
resultadoComDoisSets.setsWonP1 = 2;
resultadoComDoisSets.setsWonP2 = 0;
const cardEncerradoNov = W.renderMatchCard(resultadoComDoisSets, false, torneioResultadoComSets.id, 57, false, null,
  { readOnly: true });
ok(cardEncerradoNov.indexOf('sp-set-grid--result') === -1,
  'C7b. Novidades concluída não troca o placar canônico pela grade compacta');
ok(cardEncerradoNov.indexOf('sp-set-head') !== -1 && cardEncerradoNov.indexOf('sp-set-lbl') !== -1,
  'C7c. Novidades concluída mantém o cabeçalho SETS e as colunas do placar');

// ── O SUBPLACAR DO TIE-BREAK NO PLACAR PENDENTE ────────────────────────────
// Pergunta do dono vendo a chave (14/ago): "cadê o placar do tie-break no 5-6?".
// O card pendente montava o placar à mão (`sets.map(s => s.gamesP1)`) e descartava
// `s.tiebreak` — 5×6 no tie-break saía como "5" e "6" secos. O decidido sempre mostrou,
// porque passa por formatSetScores → _formatSetForPlayer. Agora os dois usam o MESMO.
const _sup = function (n) { return '<sup class="sp-tb-points" style="font-size:0.58em;font-weight:700;">(' + n + ')</sup>'; };
ok(cardT1.indexOf('5' + _sup(4)) !== -1, 'C10. o pendente mostra 5⁽⁴⁾ — o subplacar do tie-break do lado perdedor');
ok(cardT1.indexOf('6' + _sup(7)) !== -1, 'C11. o pendente mostra 6⁽⁷⁾ — o subplacar do tie-break do lado vencedor');

// ...e o mesmo card na CHAVE (com botões) também mostra — é o mesmo renderizador.
const _mT1 = confra().rounds[0].matches.find(m => m.id === 'm-T1');
W.AppStore.tournaments = [T];
const cardT1Chave = W.renderMatchCard(_mT1, true, T.id, 59);
ok(cardT1Chave.indexOf('6' + _sup(7)) !== -1, 'C12. na chave o placar pendente também traz o tie-break (foi ali que o dono viu)');

// Pendente SEM tie-break continua saindo limpo — nada de "(null)" ou "(undefined)".
const _semTb = confra().rounds[0].matches.find(m => m.id === 'm-T1');
_semTb.pendingResult = { scoreP1: 3, scoreP2: 6, winner: 'Elide Luccas / Moreno', useSets: true,
  sets: [{ gamesP1: 3, gamesP2: 6 }], proposedByName: 'Elide Luccas', proposedBy: 'u-elide', proposedAt: HOJE - 60000 };
const cardSemTb = W.renderMatchCard(_semTb, false, T.id, 58, false, null, { readOnly: true });
ok(cardSemTb.indexOf('<sup') === -1, 'C13. pendente sem tie-break não inventa subplacar');
ok(cardSemTb.indexOf('null') === -1 && cardSemTb.indexOf('undefined') === -1, 'C14. pendente sem tie-break não vaza null/undefined no placar');

// jogo pendente MEU continua fora das Novidades (tem seção própria de pendência)
const T3 = confra();
T3.rounds[0].matches.push(jogo('m-Z1', 'R1 Grupo Z • Jogo 1', 'Rodrigo Barth', 'Kelly Barth', 'A A', 'B B', {
  pendingResult: { scoreP1: 6, scoreP2: 1, winner: 'Rodrigo Barth / Kelly Barth', proposedByName: 'A A', proposedBy: 'u-aa', proposedAt: HOJE - 60000 }
}));
const NOV3 = secaoNovidades(render([T3]));
ok(NOV3.indexOf('R1 Grupo Z') === -1,
  'C8. pendência de jogo MEU não vira "novidade" (ela tem a seção própria de aprovação)');

// Torneios terminados recentemente mostram a última final, o terceiro lugar
// da categoria da final e os demais jogos em ordem inversa.
const T4 = confra();
T4.status = 'active';
T4.endDate = new Date(HOJE - 1000).toISOString();
T4.matchesTotal = T4.matchesDone = 4;
const seed = T4.rounds[0].matches[0];
T4.rounds[0].matches = [
  { ...seed, id:'old', resultAt:HOJE - 4 * 86400000, updatedAt:HOJE },
  { ...seed, id:'sem-data', resultAt:undefined, updatedAt:HOJE },
  { ...seed, id:'futuro', resultAt:HOJE + 3600000 },
  { ...seed, id:'semi', label:'Semifinal', isMonarch:false, bracket:'main', resultAt:HOJE - 500 },
  { ...seed, id:'third-other', label:'3º Lugar', isMonarch:false, bracket:'third', category:'B', resultAt:HOJE - 1000 },
  { ...seed, id:'final', label:'Final', isMonarch:false, bracket:'main', category:'A', resultAt:HOJE - 2000 },
  { ...seed, id:'third', label:'3º Lugar', isMonarch:false, bracket:'third', category:'A', resultAt:HOJE - 3000 }
];
const finishedNews = secaoNovidades(render([T4], {colapsada:false}));
const finishedOrder = Array.from(finishedNews.matchAll(/ id="card-([^"]+)"/g), m => m[1]);
ok(finishedOrder.join() === 'final,third,semi,third-other', 'C9. final, terceiro da categoria e outros jogos: ' + finishedOrder.join());
ok(W._dashboardTournamentIsFinished(T4, HOJE) &&
   !W._dashboardTournamentIsFinished({...T4, matchesDone:3, progressPct:100}, HOJE) &&
   !W._dashboardTournamentIsFinished({...T4, autoCloseDueAt:HOJE + 60000}, HOJE),
   'C9b. legado concluído exige contagem real, término e prazo decorridos');
ok(!W._dashboardTournamentIsFinished({
  ...T4, status:'in_progress', finishedAt:HOJE - 86400000, endDate:HOJE + 86400000
}, HOJE), 'C9d. reabertura com nova data futura invalida a conclusão anterior');
T4.rounds[0].matches.forEach(m => { m.resultAt = HOJE - 4 * 86400000; });
ok(secaoNovidades(render([T4])).length === 0, 'C9c. sem jogos nos últimos três dias, a seção some');
// ═══════════════════════════════════════════════════════════════════════════
// D. O FEED É SOMENTE LEITURA — MENOS O CONSENSO (mudança de regra, 1.9.109)
// ═══════════════════════════════════════════════════════════════════════════
// O dono é o ORGANIZADOR do fixture — é justamente esse papel que soltava "✏️ Editar"
// no card pendente, e o clique caía em ids que só existem na chave (v1.8.67).
//
// ⚠️ A REGRA MUDOU POR ORDEM DO DONO (21/ago/2026, com o print do feed): _"aqui nas
// novidades não temos os botões para os participantes aprovarem/contestarem os placares
// lançados. Elas têm que ir para o torneio para fazer isso. Alguns não entendem isso."_
// O feed segue somente-leitura para TUDO — W.O., ao vivo, painel de disputa, edição
// in-place — menos a linha de consenso, que agora aparece pra quem pode agir.
// O que este bloco trava agora é o COMO: nada de `onclick` chamando as funções da chave
// (era o clique quebrado); o despacho é por `data-pending-action`, o mesmo atributo que
// a seção "Aguardando sua aprovação" já usa e que o listener da dashboard resolve —
// inclusive o Editar, que carimba `sp_pendingEdit` e navega em vez de mexer no DOM.
ok(NOV.indexOf('onclick="window._editPendingResult') === -1, 'D2. o feed NUNCA edita por onclick (o clique que procurava ids da chave)');
ok(NOV.indexOf('onclick="window._approveResult') === -1, 'D3. nem aprova por onclick');
ok(NOV.indexOf('onclick="window._contestResult') === -1, 'D4. nem contesta por onclick');
ok(contar(NOV, 'data-pending-action="approve"') >= 1, 'D1. o jogo PENDENTE traz o Confirmar (despachado por atributo) — vi ' + contar(NOV, 'data-pending-action="approve"'));
ok(NOV.indexOf('data-tid="') > -1 && NOV.indexOf('data-mid="') > -1, 'D1b. e o botão carrega torneio + jogo (o despachante age por id, não por posição)');
// nada de W.O./ao vivo/replay voltar junto: o consenso é a ÚNICA exceção
ok(NOV.indexOf('_woClaim') === -1 && NOV.indexOf('_liveScore') === -1, 'D1c. W.O. e placar ao vivo seguem fora do feed');

// e o modo somente-leitura NÃO pode vazar pra chave: lá os botões continuam existindo.
const _rmc = W.renderMatchCard;
W.AppStore.tournaments = [T];
const cardNaChave = _rmc(T.rounds[0].matches.find(m => m.id === 'm-T1'), true, T.id, 7);
ok(cardNaChave.indexOf('<button') !== -1,
  'D5. na CHAVE (sem readOnly) o card pendente continua com botões — o modo leitura não vazou');

console.log('\n📣 NOVIDADES — grade, ordem e sem repetição');
console.log('   ' + pass + ' ok, ' + fail + ' falhas');
if (fail) { fails.forEach(f => console.log('   ✗ ' + f)); process.exit(1); }
console.log('   ✅ tudo verde');
