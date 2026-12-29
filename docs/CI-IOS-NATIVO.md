# CI nativo iOS

O workflow [`.github/workflows/ios-native.yml`](../.github/workflows/ios-native.yml)
compila o Scoreplace em um runner macOS hospedado pelo GitHub. Ele fixa o
`DEVELOPER_DIR` em Xcode 26.6 porque essa versão ainda aceita watchOS 8 e
`armv7k`, necessários ao Apple Watch Series 3.

## Fluxos

- **Disparo manual:** o job `validate` instala dependências, monta os assets do
  Capacitor e abre iPhone e Watch em simuladores. O workflow não roda por push
  ou pull request.
- **Disparo manual, sem upload:** após `validate`, o job `testflight` gera e
  valida um archive assinado, sem enviá-lo à Apple. O archive só é anexado ao
  job se `archive_recipient` for preenchido; o anexo é cifrado e fica por um dia.
- **Disparo manual com `upload_testflight=true`:** gera o mesmo archive, valida
  que `ScoreplaceWatch.app` está dentro dele e o envia ao TestFlight.

Um corte de produção encaminha a mesma build ao TestFlight e à revisão da App
Store na mesma janela. Assim que a Apple processar a build, prepare a versão
pública e a submeta com os metadados completos. A instalação e a validação
em iPhone correm pelo TestFlight em paralelo com a revisão da App Store.

## Submissão e publicação

Com o corte de produção autorizado, aguarde a build ficar válida no App Store
Connect. Confira as capturas e demais metadados do corte e use o script com
a versão e o número exato da build.

```sh
node scripts/asc.js checar-auto
node scripts/asc.js submeter <versão> --build <número> --apply
```

A API confirma o modo de liberação e o vínculo com a build antes da submissão.
Os cortes individuais usam `AFTER_APPROVAL`. A versão 3.0.0 do ScorePlace
usa `MANUAL` para aguardar o lançamento conjunto com web e Google Play.
`checar-auto` confere o modo previsto de cada versão pendente.
`node scripts/asc.js auto --apply` corrige divergências conforme essa regra.

Para o corte conjunto, o responsável pela publicação confere que web e Play
estão prontos e que a 3.0.0 Apple está em `PENDING_DEVELOPER_RELEASE`. Na
janela autorizada, usa o comando de liberação e acompanha a disponibilidade
nas lojas e na web.

```sh
node scripts/asc.js liberar 3.0.0 --apply
```

## Segredos do repositório

Criar em **GitHub → Settings → Secrets and variables → Actions**. Nunca colocar
qualquer um deles em arquivo, commit, log ou comentário.

| Segredo | Conteúdo |
| --- | --- |
| `ASC_KEY_ID` | Key ID da API do App Store Connect. |
| `ASC_ISSUER_ID` | Issuer ID da mesma API. |
| `ASC_PRIVATE_KEY_BASE64` | Conteúdo do arquivo `AuthKey_<KEY_ID>.p8`, codificado em Base64. |
| `IOS_DISTRIBUTION_CERTIFICATE_BASE64` | Certificado Apple Distribution exportado em `.p12`, codificado em Base64. |
| `IOS_DISTRIBUTION_CERTIFICATE_PASSWORD` | Senha usada na exportação do `.p12`. |
| `IOS_APP_PROVISIONING_PROFILE_BASE64` | Perfil App Store do bundle `app.scoreplace`, em Base64. |
| `IOS_WATCH_PROVISIONING_PROFILE_BASE64` | Perfil App Store do bundle `app.scoreplace.watchapp`, em Base64. |

Para gerar Base64 localmente sem expor o valor na tela, use redirecionamento
direto para a área de transferência ou para o formulário de segredo. O
certificado precisa continuar válido; ao renová-lo na Apple, atualize os dois
segredos relacionados ao `.p12`.

## Primeiro uso

1. Configurar os sete segredos.
2. Em **Actions**, abrir **iOS nativo — validação e TestFlight** e executar com
   `upload_testflight=false`. Conferir o archive e o log do companion Watch.
3. Executar novamente com `upload_testflight=true` quando a build estiver
   autorizada para TestFlight.
4. Para um corte de produção, fazer a submissão assim que a Apple processar a
   build e os metadados estiverem prontos. Em paralelo, instalar a mesma build
   pelo TestFlight e validar o login e os fluxos críticos no iPhone.

Após a primeira execução bem-sucedida, o Xcode local deixa de ser requisito para
gerar builds. Ainda pode ser útil para depuração visual em aparelho.
