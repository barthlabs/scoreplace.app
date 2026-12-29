---
name: scoreplace-checkpoints-publicacao
description: Define quando acumular entregas locais, propor um checkpoint de publicação ou realizar um corte web ou nativo do ScorePlace. Use ao planejar releases, verificar se um checkpoint merece publicação ou retomar trabalho interrompido por uma etapa de publicação.
---

# Checkpoints e publicação do ScorePlace

## Trabalho entre cortes

- Continue implementando, testando, corrigindo e integrando as próximas entregas autorizadas. Registre evidências suficientes para retomar do ponto certo. Commits locais, ensaios e builds de validação fazem parte do trabalho.
- Agrupe as mudanças até a entrega pedida pelo proprietário. Se o programa estiver perto de terminar, concentre os testes e a publicação no corte final. Reaproveite verificações que cobrem a fonte atual. Repita quando houver mudança relevante, regressão ou exigência do publicador.
- Uma autorização de publicação pendente impede aquela ação. Enquanto isso, avance com a parte independente. Revalide a dependência quando a intenção do proprietário ou o estado externo mudar. Use o controle suportado do Codex para retomar a meta a pedido do proprietário e mantenha o escopo original.
- Informe cota, progresso e previsão quando reportar o programa. Se o proprietário priorizar a conclusão sobre poupar cota, mantenha a execução enquanto houver trabalho autorizado e a cota permitir.

## Quando publicar

- Faça o corte na plataforma e no canal pedidos explicitamente pelo proprietário. Um pedido de build local, pacote para teste ou validação gera o artefato correspondente. Um pedido de produção Apple inclui o TestFlight e a submissão da mesma build à App Store no mesmo corte. Um pedido de produção Google inclui o envio dos AABs de telefone e Wear OS à Produção e a entrega do APK de telefone assinado e versionado no Google Drive para instalação direta, na mesma janela. Use sempre `contato@barthlabs.com` no Google Play Console. Entregue o APK no Google Drive pessoal do proprietário, `rstbarth@gmail.com`. Confirme a conta de cada destino antes de enviar.
- Configure cada loja para publicar a versão autorizada assim que ela própria aprovar. No App Store Connect use `AFTER_APPROVAL`. No ScorePlace no Play Console confirme que a publicação gerenciada está desativada para usar a publicação padrão. A revisão e a distribuição de cada loja seguem seu próprio andamento.
- Proponha um corte intermediário apenas quando houver um benefício concreto em adiantar a entrega. Indique o que ficaria disponível, a consequência de esperar, a plataforma e a validação necessária. Aguarde aprovação para publicar e continue o trabalho independente.
- Quando o proprietário pedir um corte conjunto, valide a web e as plataformas nativas no mesmo candidato e use a mesma versão de produto. Os números internos de build seguem as regras de cada loja. Use os publicadores e critérios do projeto, inclusive o [fluxo Apple](../scoreplace-release-apple-cloud/SKILL.md).
- Para o plano vigente do ScorePlace 2027, consulte a decisão de lançamento e as evidências em [docs/SCOREPLACE-2027.md](../../../docs/SCOREPLACE-2027.md). Conclua e valide o programa. Depois da conclusão comprovada, trate da definição da versão e do corte conjunto para web, iPhone, Apple Watch, Android e Wear OS. Até lá, prossiga com as entregas e os ensaios de produto.
