# ScorePlace 2027 · Decisão técnica de interface

## Decisão de engenharia

Adotar TypeScript estrito e módulos por responsabilidade na modernização incremental do frontend. Preservar a infraestrutura Firebase e a distribuição Capacitor durante essa etapa. Manter o DOM e os contratos existentes enquanto se extraem componentes. Reavaliar React se uma jornada complexa demonstrar benefício que compense a dependência e a integração. Esta decisão pode ser revista com novas evidências.

## Evidência

O comando `node scripts/scoreplace-2027-comparar-ui.cjs` constrói dois bundles minificados com esbuild e mede o mesmo placar em Chromium. O [resultado](scoreplace-2027-comparacao-ui.json) inclui tamanhos e amostras. Ambos produziram DOM equivalente. No ensaio inicial, os bundles isolados comprimidos tinham 1.079 bytes em vanilla e 69.648 bytes em React 19.3.1. O custo do runtime React pode ser compartilhado entre telas, algo não medido neste piloto.

Os tempos de montagem, renderização e desmontagem variam entre execuções. O ensaio inclui leitura de layout e não mede interação de usuário, rede real, manutenção, hidratação ou desempenho do aplicativo inteiro.

## Integração

O placar de notificações usa `src/domain/notification-score.ts` e o artefato gerado pelo build existente. A comparação com a função legada cobre 154 casos e três decisões de vencedor. O navegador verifica o artefato clássico em quatro larguras. O contrato de dados persistidos permanece inalterado.

## Riscos e reversão

A extração exige manter a ordem dos scripts enquanto houver dependências globais. Uma falha no carregamento do componente deixa o texto original da notificação disponível. Para reverter, restaurar a função anterior, remover a entrada do script gerado e repetir os testes de notificações e do shell. Migrações maiores exigem medir rotas completas e compatibilidade com clientes antigos.
