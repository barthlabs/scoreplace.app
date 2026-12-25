# Sistema de design ScorePlace

## Fontes

- `scoreplace-tokens.json` contém os valores semânticos compartilhados.
- `node scripts/scoreplace-design-tokens.cjs` sincroniza os valores em `css/components.css`.
- `node scripts/scoreplace-design-tokens.cjs --check` verifica divergências.
- As views em `js/views/` e os estilos em `css/` são a implementação em uso. Os protótipos ficam separados.

## Regras de apresentação

- Mostrar primeiro as informações necessárias à tarefa. Detalhes e configurações avançadas ficam acessíveis por navegação ou expansão.
- Preservar a Hero Box e a navegação global inferior. Em páginas internas, manter Voltar junto ao cabeçalho, com espaçamento compacto.
- Usar superfícies para agrupar informações relacionadas. Reservar botões para ações com rótulos claros.
- Preservar nomes completos. Em placares de duplas, cada pessoa ocupa sua linha, com pequeno espaço entre nomes. Reduzir a fonte conforme o comprimento e dar maior destaque aos números.
- Verificar contraste de texto, foco visível e estados de interação. Cor sozinha não identifica o estado.
- Usar os tokens semânticos em componentes compartilhados. Conferir a tela em largura estreita e ampla antes de alterar a aparência global.

## Verificação

Instalar as dependências do piloto com `npm ci --prefix prototypes/scoreplace-2027/react-pilot`.

```sh
node tests/scoreplace-2027-tokens.test.js
node scripts/scoreplace-2027-jornadas.cjs --axe --catalog
node scripts/scoreplace-2027-placar-visual.cjs
```

O [catálogo de capturas](../output/scoreplace-2027/catalogo/index.html) usa views reais e dados sintéticos. As capturas omitem a moldura global e não demonstram autenticação ou operações remotas. Revisar também por teclado, zoom e leitor de tela.
