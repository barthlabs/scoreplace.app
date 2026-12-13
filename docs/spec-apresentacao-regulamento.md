# Apresentação do regulamento

Leitura estática em 07/12/2026, complementada em 08/12/2026. Esta spec trata da apresentação do regulamento; a permissão para enviar um anexo está em [spec-permissao-regulamento.md](spec-permissao-regulamento.md).

## Contrato observado

O anexo original é PDF ou JPEG, com revisão, caminho privado, tamanho e SHA-256 verificados. `js/views/rules.js::_renderRegulationAttachment` permite abrir e baixar os bytes originais. PDFs enviados são desenhados página a página em canvas pelo PDF.js local, sem barra do leitor nativo; JPEG continua imagem. Metadados, tamanho e SHA-256 precisam ser confirmados antes da interpretação do anexo. Sem WebCrypto, o leitor bloqueia o anexo com mensagem explícita. Abrir/baixar o original só aparece após a conferência. Dois pares de ID de torneio e hash do anexo desviam desse leitor para HTML empacotado no aplicativo.

No caso MOVEER, o HTML tem arte e tipografia próprias e a página oferece impressão e download do PDF. No caso CULT, o HTML acrescenta ao regulamento os grupos do sorteio publicado e eventos de substituição. O renderizador CULT exige exatamente seis grupos e 48 atletas; se essa geometria não estiver presente, mostra erro em vez de fabricar a lista. O HTML é recurso do repositório, não conteúdo enviado pelo organizador.

Há ainda um terceiro desvio: **sem referência de anexo**, um ID histórico e seu sandbox vinculado apresentam um PDF empacotado no aplicativo, agora pelo mesmo leitor de páginas sem iframe. Como recurso estático versionado, esse PDF não usa o SHA-256 de anexos privados; erro de carga mantém os links para o original. Quando a referência de anexo existe, ela prevalece e segue o leitor comum ou um dos dois HTMLs acima. Falha ao carregar a referência mostra erro e nova tentativa, sem ativar o PDF embutido. A [auditoria do fallback em PDF](auditoria-pdf-regulamento-id-historico.md) registra fonte, prova e limites.

## Intenção de produto e limite

Um organizador deve poder escolher uma apresentação do regulamento compatível com os dados do seu torneio sem que o nome ou ID selecione o renderizador. O anexo original, quando existir, permanece acessível e verificável. Uma apresentação baseada em recurso empacotado precisa declarar esse recurso; não deve depender silenciosamente da identidade histórica. A escolha de uma apresentação enriquecida precisa declarar suas dependências: por exemplo, exibir grupos requer sorteio publicado e uma regra de como grupos, substituições e categorias entram no documento. A quantidade fixa de grupos do CULT não é um padrão geral.

Ainda falta decidir com o proprietário, no design system, quais apresentações serão oferecidas e como aparecerão na criação/edição. Não inferir uma opção aprovada dos dois HTMLs históricos. Não aceitar HTML arbitrário como configuração do torneio: antes disso seria necessário definir autoria, sanitização, recursos permitidos, versão, impressão, segurança e tratamento de falha. Trocar o seletor de ID por um seletor só de SHA-256 também não resolve o vínculo entre HTML e dados dinâmicos do torneio.

## Caminho de implementação verificável

Definir um descritor versionado de apresentação com conjunto fechado de variantes, validado no servidor e preservado no editor e no template. A variante enriquecida deve usar componentes e dados estruturados, sem pressupor seis grupos ou uma arte de evento. Testar dois IDs sintéticos com a mesma configuração, anexo válido e inválido, ausência de anexo, sorteio ausente, substituições e impressão. Preservar os três desvios históricos até migração dos documentos com equivalência visual e do conteúdo; retirar cada fallback após censo e verificação. Os testes atuais `tests/cult-regulation-html.test.js`, `tests/moveer-regulation-html.test.js` e `tests/regulamento-neon.test.js` cobrem partes dos leitores históricos.

## Leitor compartilhado de PDF (13/12/2026)

A apresentação do PDF original ocupa a própria página do aplicativo, com papel branco, proporção e paginação do arquivo. Não há toolbar, balões ou controles do plugin do navegador. Biblioteca e worker Mozilla PDF.js 6.5.438 são recursos locais carregados somente ao abrir um PDF; o leitor não entra no precache por adicionar cerca de 1,75 MB a toda instalação. A primeira carga depende de rede; o cache de runtime pode ajudar depois, sem garantia offline. O arquivo original permanece disponível para abrir/baixar. Renderização cancela tarefas e descarta o documento ao navegar ou substituir. O comportamento nativo Capacitor não foi medido neste corte. Testes: `tests/tournament-regulation-browser.test.js` e `tests/regulamento-neon.test.js`.
