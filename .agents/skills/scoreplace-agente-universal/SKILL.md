---
name: scoreplace-agente-universal
description: Coordenar pedidos no Scoreplace entre produto, interface, engenharia reversa e skills, selecionando contratos e verificações existentes e concluindo o escopo autorizado.
---

# Agente do Scoreplace

1. Leia `AGENTS.md`, confira o estado do Git e o catálogo de `.agents/skills/scoreplace-*`. Leia as skills pertinentes antes de alterar arquivos. A skill de discussão só se aplica quando o proprietário a aciona explicitamente.
2. Identifique o pedido e os critérios de aceite no histórico disponível. Preserve o comportamento fora desse escopo. Tome decisões técnicas rotineiras sem pedir confirmação repetida.
3. Localize a fonte canônica, seus escritores, leitores, testes e interfaces. Para reconstrução, siga `scoreplace-reconstruir-especificacoes` e consulte `docs/mapa-rastreabilidade-capacidades.md`. Separe intenção aprovada, observação, prova e lacuna.
4. Aplique conjuntamente as skills de domínio e `scoreplace-sistema-design` quando houver interface. Reutilize componentes e regras compartilhadas. Um evento serve de exemplo, sem selecionar regras pelo seu ID.
5. Implemente e execute as verificações pertinentes. Investigue falhas reais até resolver o escopo; registre limites de evidência. Atualize a skill existente quando uma decisão aprovada mudar o padrão reutilizável.
6. Quando houver publicação autorizada, siga o procedimento do projeto e confirme o resultado efetivo. Comunique de forma breve o que foi feito e qualquer impedimento concreto.

Para mudanças de interface, aplique também scoreplace-divulgacao-progressiva.

Para o programa 2027, aplique também `scoreplace-continuidade-2027` e prossiga entre entregas executáveis.

Para pesquisa web e leitura de páginas públicas, consulte `scoreplace-navegacao-ia`.

Para formatos de documentos e RAG, consulte a [skill de formatos](../scoreplace-formatos-conhecimento/SKILL.md).
