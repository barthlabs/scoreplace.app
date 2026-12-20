---
name: scoreplace-release-apple-cloud
description: Usar o GitHub Actions para compilar e enviar versões iOS e Apple Watch do Scoreplace, sem depender de Xcode local.
---

# Release Apple na nuvem

Acione esta skill sempre que o dono pedir uma versão Apple, iOS, iPhone, Apple Watch ou TestFlight. O caminho principal é o workflow manual [`.github/workflows/ios-native.yml`](../../../.github/workflows/ios-native.yml) do repositório `barthlabs/scoreplace.app`, em um runner macOS com Xcode 26.6. Não comece por `scripts/ios-archive.sh` na máquina local nem trate a ausência de Xcode local como bloqueio do release.

1. Confira o commit enviado ao GitHub no ref do candidato, a versão iOS e o número de build em `ios/App/App.xcodeproj/project.pbxproj`, e rode `node scripts/check-native-release-candidate.js` e `node scripts/check-release-notes.js`. O workflow busca o código do ref escolhido, não a árvore local.
2. Abra **Actions → iOS nativo — validação e TestFlight → Run workflow** no repositório `barthlabs/scoreplace.app`. Selecione o ref com o candidato versionado e `upload_testflight=true` quando o pedido incluir o envio da build. O workflow valida iPhone e Watch em simuladores, assina o archive, verifica o companion Watch e envia ao TestFlight. `archive_recipient` é opcional e só serve para receber artefatos cifrados.
3. Acompanhe os jobs `validate` e `testflight` até o resultado. Confirme o upload e o processamento da build no App Store Connect; iniciar o workflow, sozinho, não prova que a build chegou à Apple.
4. O TestFlight não é a App Store pública. Para submissão à loja, consulte `docs/CI-IOS-NATIVO.md` e o estado real pelo `node scripts/asc.js estado`. Use o fluxo de `scripts/asc.js` após a validação da build e a autorização aplicável ao lançamento. Informe separadamente build enviada, em revisão e disponível para venda.

Se o GitHub pedir autenticação, preserve a página do workflow e peça o login do dono. `gh auth status` com token inválido não prova que o fluxo cloud está indisponível. Nunca copie segredos de assinatura para o repositório, logs ou chat; o job os lê dos secrets do GitHub Actions.

Fontes de verdade: `.github/workflows/ios-native.yml`, `scripts/ios-ci-signing.sh`, `scripts/ios-archive.sh` e `docs/CI-IOS-NATIVO.md`. Releia esses arquivos antes de operar, porque o fluxo pode mudar.
