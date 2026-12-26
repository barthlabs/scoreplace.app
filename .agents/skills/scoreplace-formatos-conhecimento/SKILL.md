---
name: scoreplace-formatos-conhecimento
description: Escolher formatos de documentação e preservar fontes ao alimentar o RAG do ScorePlace.
---

# Formatos de conhecimento

1. Consulte a [política de formatos](../../../docs/scoreplace-2027-formatos.md) antes de escolher o formato.
2. Use Markdown para texto técnico versionado. Preserve o original autorizado quando layout, comentários, revisões, fórmulas ou dados tabulares forem relevantes.
3. Registre origem, versão, hash e referência de acesso autorizada sem dados pessoais no manifesto. Respeite as permissões da fonte.
4. Não há conversor ou importador automático neste fluxo. Confira manualmente valores e tabelas derivados antes de indexar. Não execute macros.
5. Consulte o índice local com `node scripts/scoreplace-2027-knowledge.js "consulta"`. Apenas fontes Markdown explicitamente permitidas entram na busca. O índice rejeita outras extensões. Para incluir um derivado, revise conteúdo, proveniência e autorização antes de adicioná-lo à lista.
