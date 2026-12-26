# Diagnóstico local de leituras por jornada

Em uma sessão autorizada do aplicativo, execute `window._startFsJourney()` no console, percorra a jornada e obtenha os totais com `window._endFsJourney()`. Iniciar novamente descarta a sessão anterior. Encerrar sem iniciar retorna um objeto vazio. Os totais são uma cópia e são descartados da memória ao encerrar.

A atribuição usa a rota no instante da chamada a `_noteFsReads`. Somente segmentos e rótulos permitidos são registrados. IDs, parâmetros e rótulos desconhecidos são descartados. O teto é de 256 chaves. O diagnóstico não persiste dados e não envia requisições.

## Limites

A contagem observa somente os chamadores instrumentados. Substituir `_noteFsReads` desativa essa observação. Snapshots podem vir do cache e mudanças de listeners não correspondem necessariamente à cobrança. O diagnóstico não mede escritas, exclusões ou custos monetários. Para custos reais, confronte as séries de faturamento e monitoramento autorizadas, com preços e região vigentes. Não atribua os totais agregados a uma jornada sem evidência.

## Protocolo

Registre versão, rota, início e fim, estado de cache e cenário sem identificadores pessoais. Repita a mesma tarefa com cache frio e quente. Compare contagens e latência com a linha de base. Registre ausência de instrumentação como lacuna. Não publique dados de usuários ou capturas de sessões.

Listeners ativos após uma navegação são atribuídos à rota atual, mesmo quando foram iniciados em outra tela. Para investigar a origem, compare o rótulo e o ciclo de vida do listener.
