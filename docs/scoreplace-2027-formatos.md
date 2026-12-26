# Formatos de documentação e RAG

Política aplicada ao fluxo local de conhecimento. Markdown é o formato canônico para texto técnico novo. Originais permanecem no formato adequado à sua finalidade. Não há migração automática dos documentos existentes.

## Escolha por finalidade

| Formato | Uso |
| --- | --- |
| Markdown | Texto canônico versionado de planos, decisões, skills e evidências. Títulos ajudam a localizar trechos. |
| PDF | Distribuição com layout fixo e preservação da versão publicada. OCR e tabelas exigem conferência humana. |
| DOCX | Edição colaborativa com comentários e controle de alterações. Preserve o original para manter esse histórico. |
| XLSX / XLSM | Fonte de planilhas, fórmulas e abas. Preserve o arquivo original, inclusive macros quando existirem. Não execute macros. |
| CSV | Intercâmbio de uma tabela de valores. Declare delimitador e decimal. Para pt-BR, prefira ponto e vírgula e vírgula decimal. UTF-8 sem BOM como padrão; BOM opcional para exportação ao Excel. |

Markdown facilita revisão e busca textual, mas não preserva layout, revisões ou fórmulas de planilha. Uma visão derivada de XLSX deve ser conferida contra os valores da fonte, incluindo recálculo quando necessário em ambiente autorizado. Registre divergências com valores em cache. CSV não é fonte de fórmulas.

## Originais e rastreabilidade

Guarde binários no armazenamento corporativo autorizado para a fonte, com acesso controlado. Este repositório é publicado pelo hosting e deve conter apenas texto autorizado para publicação. Registre em manifesto Markdown a referência opaca do original, versão ou hash, responsável pela autorização em registro restrito e classificação de acesso. Não inclua credenciais, nomes de inscritos, e-mails ou caminhos pessoais no manifesto público. Sem autorização de acesso, mantenha o material fora do índice.

Mantenha os manifestos revisados em docs/knowledge-manifests/ quando houver um original autorizado. Use uma referência opaca, versão ou SHA-256, classificação e estado de revisão. O diretório não é indexado automaticamente. Não publique referências sensíveis.

## Recuperação

O índice BM25 aceita somente arquivos .md na lista explícita em scripts/scoreplace-2027-knowledge.js. Revise e sanitize derivados antes de adicioná-los. Preserve referência à página, aba ou seção quando aplicável. Não há conversor nem importador instalado neste fluxo.

## Referências

- [Microsoft Document Intelligence](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/concept/retrieval-augmented-generation) descreve segmentação por estrutura.
- [Microsoft Excel](https://support.microsoft.com/en-us/excel/excel-formatting-and-features-that-are-not-transferred-to-other-file-formats) documenta perdas na exportação.
- [Microsoft Azure AI Search](https://learn.microsoft.com/en-us/azure/search/search-how-to-index-azure-blob-markdown) descreve indexação por títulos Markdown.
- [Microsoft CSV](https://support.microsoft.com/en-us/excel/save-a-workbook-to-text-format-txt-or-csv) descreve limitações da exportação de planilhas.
- [Docling](https://docling-project.github.io/docling/usage/supported_formats/) é alternativa de conversão local não instalada nem validada aqui. Modelos podem exigir download. Avaliar versão, modelos, privacidade e fidelidade antes de qualquer adoção.
