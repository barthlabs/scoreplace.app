---
name: scoreplace-release-apple-cloud
description: Usar o GitHub Actions para compilar e enviar versões iOS e Apple Watch do Scoreplace, sem depender de Xcode local.
---

# Release Apple na nuvem

Acione esta skill sempre que o dono pedir uma versão Apple, iOS, iPhone, Apple Watch ou TestFlight. O caminho principal é o workflow manual [`.github/workflows/ios-native.yml`](../../../.github/workflows/ios-native.yml) do repositório `barthlabs/scoreplace.app`, em um runner macOS com Xcode 26.6. Não comece por `scripts/ios-archive.sh` na máquina local nem trate a ausência de Xcode local como bloqueio do release.

1. Confira o commit enviado ao GitHub no ref do candidato, a versão iOS e o número de build em `ios/App/App.xcodeproj/project.pbxproj`, e rode `node scripts/check-native-release-candidate.js` e `node scripts/check-release-notes.js`. O workflow busca o código do ref escolhido, não a árvore local.
2. Abra **Actions → iOS nativo — validação e TestFlight → Run workflow** no repositório `barthlabs/scoreplace.app`. Selecione o ref com o candidato versionado e `upload_testflight=true` quando o pedido incluir TestFlight ou produção Apple. O workflow valida iPhone e Watch em simuladores, assina o archive, verifica o companion Watch e envia ao TestFlight. `archive_recipient` é opcional e só serve para receber artefatos cifrados.
3. Acompanhe os jobs `validate` e `testflight` até o resultado. Confirme o upload e o processamento da build no App Store Connect; iniciar o workflow, sozinho, não prova que a build chegou à Apple.
4. Nos cortes de produção Apple, disponibilize a mesma build no TestFlight e encaminhe-a à revisão da App Store na mesma janela. Assim que o App Store Connect processar a build e os metadados estiverem completos, use o fluxo de `scripts/asc.js` descrito em `docs/CI-IOS-NATIVO.md`. Configure `AFTER_APPROVAL` para a Apple publicar assim que aprovar, independentemente do Google Play. Se uma versão enviada com o modo manual anterior chegar a `PENDING_DEVELOPER_RELEASE`, libere-a de imediato com a autorização de produção já concedida. A instalação e os testes físicos no TestFlight correm em paralelo com a revisão. Confira os estados de TestFlight, revisão e distribuição separadamente. Um pedido só de TestFlight fica nesse canal.

Se o GitHub pedir autenticação, preserve a página do workflow e peça o login do dono. `gh auth status` com token inválido não prova que o fluxo cloud está indisponível. Nunca copie segredos de assinatura para o repositório, logs ou chat; o job os lê dos secrets do GitHub Actions.

Fontes de verdade: `.github/workflows/ios-native.yml`, `scripts/ios-ci-signing.sh`, `scripts/ios-archive.sh` e `docs/CI-IOS-NATIVO.md`. Releia esses arquivos antes de operar, porque o fluxo pode mudar.
