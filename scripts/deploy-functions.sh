#!/bin/bash
# deploy-functions.sh — deploy SEGURO das Cloud Functions: SEMPRE alvejado por nome.
#
# POR QUE EXISTE (incidente 02/ago/2026): os três codebases (functions/,
# functions-autodraw/, functions-stripe/) se enxergam como "default" —
# `firebase deploy --only functions` de qualquer um deles lista as funções dos
# OUTROS como "a deletar". Com `--force` DELETA (aconteceu: a raiz apagou
# autodraw+stripe, o autodraw apagou as ~49 principais; ~15min de outage).
# Sem `--force`, o não-interativo ABORTA. O único caminho seguro é o deploy
# alvejado pelos nomes — que é o que este script monta sozinho, lendo os
# exports do código. Ver memória project_autodraw_deploy_footgun.
#
# Uso:
#   scripts/deploy-functions.sh main --only applyCanonicalRegistrationMigration
#                                              # publica somente funções principais nomeadas
#   scripts/deploy-functions.sh autodraw --only drawRound,updateTournamentConfiguration
#                                              # mudança comum: publicar apenas os exports afetados
#   scripts/deploy-functions.sh autodraw --all --recovery --reason 'Restaurar codebase após perda de funções'
#                                              # recuperação extraordinária de todo o codebase
#   scripts/deploy-functions.sh main --all --dry-run
#                                              # só mostra o comando, não roda
#
# NUNCA rodar `firebase deploy --only functions` puro nem `--force` na mão.
# --interactive-retry aceita só os lotes do relatório. Confirme apenas
# o prompt de retentativa. Responda não a qualquer exclusão ou migração.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="scoreplace-app"

# ⛔⛔ A CONTA DE SERVIÇO TEM DE VENCER A SESSÃO DE USUÁRIO VELHA.
#
# MEDIDO em 14/set/2026: com a chave durável LIGADA, o deploy mesmo assim morreu em
# "For CI servers and headless environments, generate a new token" — a CLI do Firebase
# PREFERE a sessão de usuário guardada (`~/.config/configstore/firebase-tools.json`), e
# aquela sessão tinha expirado. Ou seja: ter a credencial durável não bastava; era preciso
# a CLI não achar a outra.
#
# `XDG_CONFIG_HOME` aponta o cofre de credenciais da CLI para um diretório vazio: sem sessão
# de usuário para achar, ela usa a conta de serviço. Mexe SÓ nisso — trocar `HOME` também
# resolveria, mas levaria junto cache do npm e tudo o mais.
#
DRY=0
ONLY=""
ALL=0
RECOVERY=0
INTERACTIVE_RETRY=0
REASON=""

die() { echo "✗ $*" >&2; exit 1; }

ALVO="${1:-}"
shift || true
while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1; shift ;;
    --all) ALL=1; shift ;;
    --recovery) RECOVERY=1; shift ;;
    --interactive-retry) INTERACTIVE_RETRY=1; shift ;;
    --reason)
      [ "$#" -ge 2 ] || die "--reason exige uma justificativa"
      REASON="$2"
      shift 2
      ;;
    --only)
      [ "$#" -ge 2 ] || die "--only exige uma lista de nomes de funções"
      ONLY="$2"
      shift 2
      ;;
    *) die "opção desconhecida: $1" ;;
  esac
done

# Uma mudança em functions/index.js não implica que os ~132 exports mudaram.
# Exigir o alvo nominal elimina o deploy amplo acidental, que é caro, lento e
# aumenta a superfície de falha. `--all` existe somente para recuperação ou
# mudança transversal deliberada e precisa ser visível no comando.
[ -z "$ONLY" ] || [ "$ALL" = "0" ] || die "use --only OU --all, nunca os dois"
if [ "$INTERACTIVE_RETRY" = "1" ]; then
  [ "$ALVO" = "main" ] && [ "$ALL" = "0" ] && [ "$RECOVERY" = "0" ] ||
    die "--interactive-retry exige main com --only e sem recuperação"
  case "$ONLY" in
    buildTournamentFinalReport|getTournamentFinalReport,deliverTournamentFinalReport|deliverTournamentFinalReport,getTournamentFinalReport) ;;
    *) die "--interactive-retry aceita somente os dois lotes do relatório final" ;;
  esac
  if [ "$DRY" != "1" ]; then
    [ -t 0 ] && [ -t 1 ] || die "--interactive-retry exige entrada e saída em terminal"
    [ "$(uname -s)" = "Darwin" ] && [ -x /usr/bin/script ] ||
      die "--interactive-retry exige o gravador de terminal do macOS"
  fi
fi

if [ "$ALL" = 1 ] && [ "$DRY" != 1 ]; then
  [ "$RECOVERY" = 1 ] && [ "${#REASON}" -ge 20 ] ||
    die "--all em produção é só para recuperação: use --only nome[,nome]; recuperação exige --recovery --reason 'motivo concreto (20+ caracteres)'"
  [ -t 0 ] || die "recuperação completa exige terminal interativo; automação e entrada redirecionada não podem publicar todas as Functions"
  CONFIRMATION=""
  read -r -p "Digite RECUPERAR TODAS AS FUNCTIONS para prosseguir: " CONFIRMATION
  [ "$CONFIRMATION" = 'RECUPERAR TODAS AS FUNCTIONS' ] || die "recuperação completa não confirmada"
  echo "⚠️ RECUPERAÇÃO COMPLETA DE FUNCTIONS: $REASON"
elif [ "$RECOVERY" = 1 ] && [ "$ALL" != 1 ]; then
  die "--recovery exige --all"
fi

# `--dry-run` só constrói e mostra a lista de funções. Ele é usado pelo gate
# unitário para validar o runbook em um runner sem segredos Firebase; pedir a
# conta de serviço aqui transformava uma verificação puramente local em uma
# falha de CI e gerava alertas falsos de deploy. Credenciais são necessárias
# exclusivamente no caminho que de fato invoca `firebase deploy`.
if [ "$DRY" != "1" ]; then
  source "$ROOT/scripts/firebase-credencial-persistente.sh"
  sp_preparar_credencial_firebase "$ROOT" "$PROJECT"
fi

# Monta "functions:a,functions:b,…" a partir dos exports CJS (^exports.nome).
targets_cjs() { # $1=arquivo $2=prefixo (ex.: "functions:" ou "functions:stripe:")
  grep -o '^exports\.[A-Za-z0-9_]*' "$1" | sed "s/exports\./$2/" | sort -u | paste -sd, -
}
# Idem pra exports ESM (^export const nome).
targets_esm() {
  grep -o '^export const [A-Za-z0-9_]*' "$1" | sed "s/export const /$2/" | sort -u | paste -sd, -
}

# Limita o deploy a exports existentes. O prefixo faz a mesma validação servir
# tanto ao codebase principal quanto aos codebases nomeados.
selected_targets() { # $1=todos os alvos, $2=prefixo do codebase
  local all="$1" prefix="$2"
  if [ -z "$ONLY" ]; then
    [ "$ALL" = "1" ] || die "$prefix exige --only nome[,nome] ou --all explícito; recusei publicar todos os exports por omissão"
    printf '%s' "$all"
    return 0
  fi

  local out="" name candidate
  local IFS=','
  read -r -a names <<< "$ONLY"
  # Um deploy normal nunca pode iniciar mais de um lote de dez Functions.
  # Se mais exports mudaram, revisar e publicar cada grupo nominalmente.
  [ "${#names[@]}" -le 10 ] || die "--only aceita no máximo 10 Functions por execução; divida e revise os alvos"
  for name in "${names[@]}"; do
    [[ "$name" =~ ^[A-Za-z0-9_]+$ ]] || die "nome de função inválido em --only: $name"
    candidate="${prefix}${name}"
    [[ ",$all," == *",$candidate,"* ]] || die "--only pediu export inexistente: $name"
    out="${out:+$out,}$candidate"
  done
  [ -n "$out" ] || die "--only não selecionou nenhuma função"
  printf '%s' "$out"
}

deploy_dir() { # $1=dir $2=targets $3=descrição $4=pkgdir $5=confirmação estrita
  local dir="$1" targets="$2" desc="$3" pkgdir="${4:-$1}" strict_completion="${5:-}"
  [ -n "$targets" ] || die "$desc: nenhum export encontrado — lista de alvos vazia (abortando por segurança)"
  local n; n=$(echo "$targets" | tr ',' '\n' | wc -l | tr -d ' ')
  echo "── $desc: $n função(ões) alvejada(s)"
  if [ "$DRY" = 1 ]; then
    if [ "$INTERACTIVE_RETRY" = "1" ]; then
      echo "   (dry-run interativo) cd $dir && firebase deploy --project $PROJECT --only $targets"
    else
      echo "   (dry-run) cd $dir && firebase deploy --project $PROJECT --non-interactive --only $targets"
    fi
    return 0
  fi
  # As deps do CODEBASE, não as de onde o firebase roda — no principal os dois diretórios
  # são diferentes ($ROOT × $ROOT/functions) e a raiz TEM node_modules (dos testes), então
  # checar o do dir dava "instalado" e o deploy morria em "Couldn't find firebase-functions
  # package in your source code" (aconteceu num worktree limpo, 04/ago/2026). Checar o pacote
  # em vez da pasta também cobre node_modules pela metade.
  [ -d "$pkgdir/node_modules/firebase-functions" ] || (cd "$pkgdir" && npm ci)
  # ⛔ O CLI pode imprimir "Deploy complete!" e sair não-zero. Isso não pode derrubar um
  # deploy que chegou ao fim, mas também não pode transformar QUALQUER erro em sucesso: sem o
  # marcador explícito, não há evidência de publicação e o próximo codebase não deve rodar.
  # A frase final, porém, não apaga uma função que falhou para subir: health-check, atualização
  # recusada e erro de quota deixam o codebase parcialmente velho. Esses casos NUNCA podem
  # gerar carimbo verde nem abrir caminho para o hosting.
  # O CLI dispara as mutações de cada alvo em paralelo. Mandar ~100 funções de
  # uma vez excede a quota regional, produz rollout parcial e, pior, pode
  # acabar com "Deploy complete" no rodapé. Dez por leva mantém cada mutação
  # verificável; a próxima só começa depois da anterior terminar saudável.
  local _batch_size=10 _batch="" _count=0 _target
  local IFS=','
  read -r -a _targets <<< "$targets"
  for _target in "${_targets[@]}"; do
    _batch="${_batch:+$_batch,}$_target"
    _count=$((_count + 1))
    if [ "$_count" -eq "$_batch_size" ]; then
      _deploy_batch "$dir" "$_batch" "$desc" "$strict_completion"
      _batch=""; _count=0
    fi
  done
  [ -z "$_batch" ] || _deploy_batch "$dir" "$_batch" "$desc" "$strict_completion"
}

_deploy_batch() { # $1=dir $2=targets (máx. 10) $3=descrição $4=confirmação estrita
  local dir="$1" targets="$2" desc="$3" strict_completion="${4:-}" _rc=0 _log
  local -a firebase_args=(deploy --project "$PROJECT" --non-interactive --only "$targets")
  local scoped_targets=""
  if [ "$ALVO" = "main" ] && [ -n "$ONLY" ]; then scoped_targets="$targets"; fi
  _log="$(mktemp)"
  echo "   · publicando lote: $(echo "$targets" | tr ',' '\n' | wc -l | tr -d ' ') função(ões)"
  if [ "$INTERACTIVE_RETRY" = "1" ]; then
    firebase_args=(deploy --project "$PROJECT" --only "$targets")
    if (cd "$dir" && SP_MAIN_DEPLOY_TARGETS="$scoped_targets" /usr/bin/script -q "$_log" firebase "${firebase_args[@]}"); then
      _rc=0
    else
      _rc=$?
    fi
    tr -d '\r' <"$_log" >"${_log}.plain"
    mv "${_log}.plain" "$_log"
  else
    if (cd "$dir" && SP_MAIN_DEPLOY_TARGETS="$scoped_targets" firebase "${firebase_args[@]}") >"$_log" 2>&1; then
      _rc=0
    else
      _rc=$?
    fi
    cat "$_log"
  fi
  if [ -n "$strict_completion" ] && { [ "$_rc" != 0 ] ||
      ! grep -q 'Deploy complete!' "$_log" ||
      grep -Eqi 'failed to (create|update|deploy)( (the|a))? function|functions deploy had errors' "$_log"; }; then
    rm -f "$_log"
    die "$desc: lote principal não confirmado — não emitir recibo"
  fi
  if grep -Eqi 'Could not create or update Cloud Run service|Container Healthcheck failed|failed to update function|Quota exceeded' "$_log"; then
    rm -f "$_log"
    die "$desc: Firebase relatou função sem revisão saudável ou atualização recusada — abortando sem carimbar"
  fi
  if [ "$INTERACTIVE_RETRY" = "1" ] && { [ "$_rc" != "0" ] || ! grep -q 'Deploy complete!' "$_log"; }; then
    rm -f "$_log"
    die "$desc: confirmação interativa não terminou com deploy confirmado"
  fi
  if [[ "$_rc" != "0" ]]; then
    if ! grep -q 'Deploy complete!' "$_log"; then
      rm -f "$_log"
      die "$desc: firebase saiu com código $_rc sem confirmar 'Deploy complete!' — abortando"
    fi
    if [ "$ALVO" = "autodraw" ] && [ -n "$ONLY" ]; then
      rm -f "$_log"
      die "$desc: deploy direcionado saiu com código $_rc — não emitir recibo mesmo com marcador final"
    fi
    echo "⚠ firebase saiu com código $_rc DEPOIS de confirmar o deploy; seguindo pela evidência do CLI."
  fi
  rm -f "$_log"
  if [ "$ALVO" = "autodraw" ] && [ -n "$ONLY" ] && [ "${SP_DEFER_AUTODRAW_RECEIPT:-0}" != 1 ]; then
    SP_DEPLOY_CONFIRMED=1 node "$ROOT/scripts/check-backend-publicado.js" --registrar-funcoes "$targets"
  fi
}

do_main() {
  local all targets main_tree=""
  all="$(targets_cjs "$ROOT/functions/index.js" 'functions:')"
  targets="$(selected_targets "$all" 'functions:')" || return $?
  # E05 aposentou a projeção de results. A flag do reconciliador antigo fica
  # false de propósito e não pode bloquear o gatilho de roster/W.O. que sobrou.
  # Antes de alvejá-lo, provar no código ativo que não há escritor de espelho.
  if [[ ",$targets," == *",functions:syncMatchRosters,"* ]]; then
    node "$ROOT/tests/espelho-results-segue-jogo-dividido.test.js" >/dev/null ||
      die "E05: gatilho de roster não passou na guarda de fonte física única"
  fi
  # O recibo principal exige um lote nominal com --only.
  if [ "$DRY" != 1 ] && [ -n "$ONLY" ] && [ -f "$ROOT/scripts/check-backend-publicado.js" ]; then
    main_tree="$(node "$ROOT/scripts/check-backend-publicado.js" --preparar-main "$targets")"
  fi
  deploy_dir "$ROOT" "$targets" \
    "principal (functions/)" "$ROOT/functions" "$main_tree"
  if [ -n "$main_tree" ]; then
    SP_DEPLOY_CONFIRMED=1 node "$ROOT/scripts/check-backend-publicado.js" --registrar-main "$targets" "$main_tree"
  fi
  # O Hosting novo delega o aviso e o aceite ao servidor. Só carimbe após
  # confirmar as três callables nesta execução; --dry-run nunca cria recibo.
  if [ "$DRY" != 1 ] &&
     ! { [ "${SP_SKIP_INVITE_RECEIPT:-0}" = 1 ] && [ -n "${FIREBASE_FALSO_SAIDA:-}" ]; } &&
     [[ ",$targets," == *",functions:mutateHostOrganization,"* ]] &&
     [[ ",$targets," == *",functions:respondHostInvite,"* ]] &&
     [[ ",$targets," == *",functions:manageTournamentReferee,"* ]]; then
    SP_DEPLOY_CONFIRMED=1 node "$ROOT/scripts/check-invite-functions-published.js" --stamp
  fi
}
do_autodraw() {
  local all targets
  all="$(targets_cjs "$ROOT/functions-autodraw/index.js" 'functions:')"
  targets="$(selected_targets "$all" 'functions:')" || return $?
  if [ "$DRY" != 1 ]; then
    [ -z "$(git -C "$ROOT" status --porcelain)" ] || die "autodraw: árvore suja; recusado carimbar SHA diferente do artefato"
    node "$ROOT/scripts/check-vendor-fresh.js" || die "autodraw: vendor desatualizado"
    [ -d "$ROOT/functions-autodraw/node_modules" ] || (cd "$ROOT/functions-autodraw" && npm ci)
    (cd "$ROOT/functions-autodraw" && node copy-vendor.js && node test-draw.js) \
      || die "autodraw: test-draw.js falhou — NÃO deployar sorteio quebrado"
    node "$ROOT/functions-autodraw/test-tournament-summary-reconcile.js" \
      || die "autodraw: reconciliação do resumo falhou — NÃO publicar gatilhos de resumo"
    if [[ "$DRY" != 1 && ",$targets," == *,functions:endMatchOnCourt,* ]]; then
      local cut_args=()
      if [[ -n "${SP_END_COURT_CUT_ID:-}" ]]; then cut_args=("$SP_END_COURT_CUT_ID"); fi
      node "$ROOT/scripts/end-court-readiness.js" --invalidate "${cut_args[@]}" \
        || die "endMatchOnCourt: não foi possível invalidar readiness antes do deploy"
    fi
  fi
  deploy_dir "$ROOT/functions-autodraw" "$targets" "autodraw (functions-autodraw/)"
  [ "$DRY" = 1 ] || echo "⚠️  commitar o diff de functions-autodraw/vendor/ (o predeploy re-sincroniza)"
}
do_stripe() {
  # Codebase NOMEADO ("stripe") → o filtro EXIGE o prefixo do codebase.
  local all targets
  all="$(targets_esm "$ROOT/functions-stripe/index.js" 'functions:stripe:')"
  targets="$(selected_targets "$all" 'functions:stripe:')" || return $?
  deploy_dir "$ROOT/functions-stripe" "$targets" "stripe (functions-stripe/)"
}

case "$ALVO" in
  main)     do_main ;;
  autodraw) do_autodraw ;;
  stripe)   do_stripe ;;
  all)      do_main; do_autodraw; do_stripe ;;
  *) die "uso: scripts/deploy-functions.sh [main|autodraw|stripe|all] [--dry-run] [--only nome[,nome] | --all --recovery --reason motivo]" ;;
esac
# ⭐ CARIMBA — e SÓ o escopo que realmente foi publicado, SÓ em deploy de verdade.
# ⛔ Carimbar em `--dry-run`, ou carimbar "backend" ao publicar o codebase `main`, faria o carimbo
# provar o que não aconteceu: a web subiria contra Rules ou sorteio velhos com o portão verde.
# ⛔ E SÓ EM DEPLOY COMPLETO DO CODEBASE: com `--only X` publica-se UMA função, mas o carimbo diria
# que todo o `functions-autodraw` está no ar no SHA mais novo — uma função alterada e não
# selecionada continuaria velha com o portão verde.
if [ "$DRY" != "1" ] && [ -z "${ONLY:-}" ] && { [ "$ALVO" = "autodraw" ] || [ "$ALVO" = "all" ]; }; then
  node "$(dirname "$0")/check-backend-publicado.js" --carimbar autodraw || true
fi
echo "✓ deploy alvejado concluído — conferir com: firebase functions:list --project $PROJECT"
