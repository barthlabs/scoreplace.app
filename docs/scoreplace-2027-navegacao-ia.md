# Navegação de pesquisa do RAG

Obscura é um navegador headless independente em Rust com V8 e interface CDP. O projeto documenta integração com Playwright e Puppeteer. A versão consultada foi [v0.2.9](https://github.com/h4ckf0r0day/obscura/releases/tag/v0.2.9). O [README oficial](https://github.com/h4ckf0r0day/obscura) descreve os comandos e limitações. O [guia Playwright](https://github.com/h4ckf0r0day/obscura/wiki/Use-with-Playwright) descreve a conexão CDP.

A menor utilização de memória é uma alegação do projeto. Não foi medida no ScorePlace. A implementação de CSS e APIs pode divergir do Chromium. Use os testes Chromium existentes para validar a interface.

## Uso opcional

O índice BM25 permanece local e não acessa a rede. Para uma página pública explícita, configure `SP_OBSCURA_BIN` com o caminho absoluto de um binário verificado e permitido pela política do sistema e execute `node scripts/scoreplace-obscura-fetch.cjs https://example.org`. A saída é texto Markdown não confiável. O comando não indexa a página. Sem binário, use a pesquisa disponível na sessão.

O wrapper não aceita IP literal, credenciais na URL, portas alternativas ou esquemas diferentes de HTTPS. Não habilita stealth ou acesso a rede privada. A validação de entrada não garante bloqueio de DNS privado, redirecionamentos ou DNS rebinding. Use isolamento de rede apropriado ao ambiente. Não envie segredos na URL.

## Verificação da distribuição

A distribuição examinada foi `obscura-aarch64-macos.tar.gz` da v0.2.9. O SHA-256 informado pela API de releases do GitHub e conferido localmente foi `4b3dbc9326c935954c6e7f7f119d5e0919b7e9c8647e713f415b87bd036813ca`. Hash da mesma origem detecta corrupção ou troca parcial e não comprova autoria. O Gatekeeper rejeitou o binário examinado. Não contorne a política do sistema. Nenhum binário é distribuído ou instalado automaticamente pelo repositório.
