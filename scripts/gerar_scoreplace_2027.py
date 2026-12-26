from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from xml.sax.saxutils import escape
from pathlib import Path
import re

out=Path(__file__).resolve().parents[1]/'output'/'pdf'/'ScorePlace-2027.pdf'
out.parent.mkdir(parents=True,exist_ok=True)
c=canvas.Canvas(str(out),pagesize=A4)
c.setTitle('ScorePlace 2027 | Plano de evolução')
W,H=A4
ink='#142B39'; muted='#476171'; accent='#006A65'; pale='#EAF4F1'
pages=[
('01','Direção do programa','Uma referência para decisões e continuidade',[
('Objetivo','Evoluir o ScorePlace para uma experiência esportiva clara, elegante e confiável. O organizador configura capacidades combináveis. O atleta encontra suas ações com poucos passos. A operação preserva dados e resultados.'),
('Ponto de partida','A auditoria estática examinou a versão web 2.8.28 e os contratos locais. Encontrou estilos dispersos, scripts clássicos carregados em conjunto e concentração de lógica em arquivos grandes. A versão atual e as métricas reais precisam ser verificadas antes de executar.'),
('Destino','Jornadas consistentes, informação essencial visível, detalhes sob demanda, navegação previsível e componentes verificáveis. A tecnologia deve demonstrar ganho em pilotos comparáveis.'),
('Como consultar','As páginas iniciais registram o plano e suas etapas históricas. As páginas finais trazem o estado de cada edição. O Markdown no repositório é a referência contínua.')]),
('02','Metas e medição','Propostas para validar após a linha de base',[
('Experiência','Medir conclusão e tempo de tarefas de criar torneio, consultar jogos e abrir notificações. Meta proposta de ao menos 90% de conclusão nos testes moderados. Registrar amostra, erros e dificuldades.'),
('Acessibilidade','Verificar contraste de texto normal de pelo menos 4,5:1, navegação por teclado, foco visível e ampliação. Avaliar critérios WCAG 2.2 aplicáveis, com testes automáticos e revisão manual.'),
('Desempenho','Medir LCP, INP e CLS por dispositivo e rede. Referências de boa experiência são LCP até 2,5 s, INP até 200 ms e CLS até 0,1 no percentil 75. Medir também bytes e tempo até a primeira ação.'),
('Confiabilidade','Comparar erros, latência p95, leituras e escritas por jornada. Exigir testes de autorização, concorrência e recuperação antes da migração. Definir limites operacionais a partir da medição inicial.')]),
('03','Fases 1 e 2','Da evidência ao desenho aprovado',[
('1 · Linha de base','Inventariar jornadas, restrições e origem de cada regra. Medir sessões representativas, dispositivos, rede, custos e operações críticas. Entregar protocolo reproduzível e lacunas. Saída quando os dados permitirem comparar alternativas.'),
('2 · Protótipos','Criar duas direções para Início, Torneios e Notificações. Usar nomes longos, placares, estados vazios e erros. Comparar nos mesmos cenários e registrar a decisão visual do proprietário.'),
('Contrato de interface','Preservar retorno acessível no cabeçalho das páginas internas e navegação inferior. Mostrar informações essenciais primeiro. Evitar mensagens duplicadas. Em placares, separar atletas por linha e destacar números.'),
('Evidência de saída','Guardar links ou capturas dos protótipos, resultados de tarefas e decisões. Mudanças de identidade visual ampla aguardam a decisão do proprietário.')]),
('04','Fases 3 e 4','Tecnologia e sistema compartilhado',[
('3 · Pilotos técnicos','Comparar TypeScript com módulos ES e Vite ao cenário atual. Avaliar React quando houver ganho demonstrável. Manter Firebase e Capacitor no piloto. Medir desempenho, acessibilidade, esforço e integração.'),
('Decisão de arquitetura','Registrar alternativas, evidências, custos de manutenção, riscos e reversão. PostgreSQL pode ser avaliado se métricas mostrarem uma necessidade que justifique a migração. Nenhuma troca integral está aprovada.'),
('4 · Sistema de design','Definir tokens semânticos de cor, tipografia, espaçamento e foco. Documentar componentes, estados, densidade e comportamento de nomes longos. Criar catálogo visual e testes de regressão.'),
('Evidência de saída','Demonstrar componentes nas telas piloto em 320, 390, 768 e 1440 px. Revisar teclado, zoom e contraste. Usar Playwright e axe-core como apoio à revisão humana.')]),
('05','Fases 5 e 6','Entrega progressiva e operação',[
('5 · Migração por jornada','Migrar uma jornada por vez. Verificar paridade funcional, regras esportivas, permissões, compatibilidade de clientes antigos, cache e modo offline. Preparar reversão antes de publicar.'),
('Publicação','Usar o fluxo autorizado do projeto. Registrar commit, versão, testes e verificação da versão pública. Monitorar erros e latência após a publicação. Reverter se houver regressão crítica.'),
('6 · Revisão operacional','Comparar os indicadores com a linha de base. Investigar custo por torneio e documentos com contenção. Ajustar o plano conforme evidências e registrar decisões.'),
('Conclusão','Encerrar cada jornada com evidências de paridade e melhoria ou justificativa explícita. O programa termina quando as jornadas priorizadas forem verificadas e o acompanhamento operacional estiver estabelecido.')]),
('06','Produto e limites','Contratos que devem sobreviver à evolução',[
('Torneios','Formatos são capacidades configuráveis. Super 8, eliminatória e Rei/Rainha podem ser presets editáveis por usuário. Categoria é opcional. Validar a composição das fases e a fonte persistida de cada decisão.'),
('Identidade e resultados','Cada atleta deve ter identidade consistente. Impedir duplicação indevida na mesma partida sem inventar substitutos para dados históricos. Verificar edição, confirmação e persistência com testes de concorrência.'),
('Apresentação','Rodadas e jogos precisam de identificação correta. Quando a visualização for por colunas de rodadas, agrupar jogos da mesma rodada na mesma coluna. Indicar fase e número do jogo. Data pode ficar no canto inferior direito.'),
('Proteções','Preservar autenticação, autorização, privacidade e integridade. Inventariar limites com origem e motivo. Remover restrições de produto sem justificativa após verificar seus consumidores e efeitos.')]),
('07','Conhecimento e RAG','Como manter decisões recuperáveis',[
('Conceito','RAG combina recuperação de fontes com geração de respostas. O agente consulta trechos relevantes e responde com base nas fontes, conferindo o contexto original. O plano é uma das fontes.'),
('Implementação atual','O repositório contém busca lexical BM25 local em fontes permitidas. Os resultados incluem arquivo, linhas e SHA-256. O índice é reconstruído a cada consulta. As instruções dos agentes indicam o plano e o comando de consulta.'),
('Uso e limites','Executar node scripts/scoreplace-2027-knowledge.js seguido da consulta entre aspas. Abrir a fonte para confirmar vigência. A busca pode perder sinônimos. Não há embeddings nem integração ao aplicativo público.'),
('Evolução','Medir relevância com perguntas reais antes de adicionar busca vetorial. Separar decisões aprovadas de propostas. Não indexar credenciais ou dados pessoais. Registrar origem e versão das fontes.')]),
('08','Rotina de acompanhamento','Roteiro para cada sessão',[
('Ao começar','Abrir docs/SCOREPLACE-2027.md, conferir branch e git status, ler skills relevantes e consultar fontes. Identificar fase, última evidência, bloqueios e próxima entrega. Verificar o código antes de assumir que algo foi publicado.'),
('Durante','Escolher uma entrega pequena. Registrar hipótese, critérios de aceitação e arquivos envolvidos. Verificar impacto em jornadas e preservar trabalho concorrente. Testar o comportamento relevante.'),
('Ao terminar','Atualizar estado e diário no plano central. Registrar comandos, resultados, evidências, pendências, responsável e branch. Se houver publicação, anotar versão e confirmação pública. A próxima sessão retoma desse registro.'),
('Revisão recorrente','Revisar após cada entrega e periodicamente com o proprietário. Comparar metas com medições. Se a direção falhar, registrar a hipótese rejeitada e revisar a próxima etapa antes de expandir.')]),
('09','Fontes e registro','Referências para auditoria e revisão',[
('Fontes do projeto','docs/SCOREPLACE-2027.md é o plano editável central. docs/avaliacao-arquitetura-scoreplace.md e docs/relatorio-redesenho-scoreplace.md registram o diagnóstico. docs/sistema-design-scoreplace.md contém o contrato visual.'),
('Referências técnicas','WCAG 2.2 — w3.org/TR/WCAG22/ · Web Vitals — web.dev/articles/vitals · Playwright — playwright.dev/docs/test-snapshots · axe-core — github.com/dequelabs/axe-core. Consultar a documentação vigente antes de adotar mudanças.'),
('Registro por entrega','Data e responsável · fase e objetivo · hipótese · arquivos e branch · testes e resultados · evidências · decisão · riscos · próxima ação. Registrar resultados reais e marcar estimativas como propostas.'),
('Controle desta edição','Edição 1.6 do plano ScorePlace 2027. O PDF é uma fotografia do estado inicial. O Markdown do repositório é a referência atualizável. Gerar nova edição após mudanças relevantes e registrar a data e o commit correspondente.')])]
pages.append(('10','Linha de base · atualização','Evidências da primeira rodada',[
('Inventário','Versão 2.8.28, commit 6138f7e09. O HTML referencia 153 scripts e 146 arquivos locais distintos somam 13.619.640 bytes de fonte. A soma gzip individual é 4.040.301 bytes.'),
('Ensaio local','Dez inicializações em Chromium, cinco por largura de 390 e 1440 px. O ensaio registrou 14.184.128 bytes por execução com fontes sem minificação. Milhares de requisições externas foram bloqueadas.'),
('Limitação','Sem dados remotos ou autenticação, os tempos de pintura não representam a experiência real. O ensaio não mede distribuição minificada, custos, cache quente ou interações de usuários.'),
('Próximo passo','Preparar ambiente isolado com emuladores ou fixtures. Investigar as tentativas de rede e medir Início, Torneios e Notificações em condições comparáveis. Consultar docs/scoreplace-2027-linha-base.md para comandos e evidências.')]))
pages.append(('11','Piloto visual','Estado da segunda rodada',[
('Entregue localmente','Protótipo navegável com direções clara e azul para Início, Torneios e Notificações. Inclui exemplo de rodadas em colunas e placares. Abrir prototypes/scoreplace-2027/index.html no navegador.'),
('Verificação','O teste scripts/scoreplace-2027-prototipo-test.cjs verificou navegação, retorno, troca de tema e largura em Chromium a 390 e 1440 px. Capturas estão em output/scoreplace-2027.'),
('Limites','O piloto usa dados fictícios e destinos de demonstração. A revisão visual, acessibilidade completa e integração com dados reais permanecem pendentes. O aplicativo público não foi alterado.'),
('Próxima etapa','Revisar as direções com o proprietário, testar cenários de uso e preparar ambiente isolado. Comparar alternativas técnicas antes de migrar jornadas.')]))
pages.append(('12','Continuidade e placares','Entrega local e verificações',[
('Skill de continuidade','A skill scoreplace-continuidade-2027 orienta o agente a implementar, testar, registrar e avançar para a próxima entrega executável. O agente universal e as instruções do projeto apontam para ela.'),
('Notificações','A apresentação local separa parceiros em linhas e aumenta os números dos sets. O formato legado usa o separador com espaços. Nomes são escapados antes da renderização.'),
('Verificações','Passaram os testes específicos de nomes, placar estruturado, conhecimento, catálogo e navegação do protótipo. A revisão visual integrada continua pendente.'),
('Estado','O programa segue em andamento. Não houve publicação do código de interface. A continuidade depende de uma sessão ativa e das permissões disponíveis.')]))
pages.append(('13','Retomada local','Continuidade operacional',[
('Agendamento','Uma automação local foi criada para retomar o programa a cada hora nesta conversa. Ela consulta o plano e o estado do Git. A disponibilidade do computador e do Codex condiciona a execução.'),
('Estado observado','O agendamento estava ativo na verificação realizada logo após a criação. O primeiro horário ainda não havia chegado. A configuração ativa não comprova que uma execução agendada ocorreu.'),
('Verificações','Passaram testes de identidade, navegação, notificações e hierarquia visual do placar. As alterações de interface seguem locais. A publicação e a implementação completa permanecem pendentes.'),
('Conclusão','A skill orienta a execução entre entregas e o registro de evidências. Após comprovar os critérios finais, pausar a automação. Consultar o plano central para o estado mais recente.')]))
pages.append(('14','Jornadas e tecnologia','Evidências do piloto técnico',[
('Jornadas reais em isolamento','As views de Início, Torneios e Notificações foram renderizadas com usuário sintético e sem Firebase. Doze combinações de tela e largura passaram na verificação de transbordamento.'),
('Piloto TypeScript','Um renderizador tipado de placar passou na verificação estrita e produziu HTML igual ao atual em quatro casos sintéticos. Os nove domínios existentes também passaram na checagem de compilação.'),
('Limites','Torneios foi testado vazio. Os testes ainda não cobrem interações autenticadas completas, dados de campo ou custo. A paridade do piloto não decide a arquitetura geral.'),
('Continuidade','O objetivo ativo orienta entregas sucessivas até a conclusão comprovada. Consultar docs/SCOREPLACE-2027.md e os arquivos JSON de evidência para o estado atualizado.')]))
pages.append(('15','Sistema compartilhado','Tokens e verificação visual',[
('Implementação local','Os tokens semânticos são definidos em design/scoreplace-tokens.json e sincronizados com o CSS. O placar de notificações usa um domínio TypeScript integrado à aplicação.'),
('Acessibilidade','O ensaio com axe-core verificou Início, Torneios vazio e preenchido e Notificações em 320, 390, 768 e 1440 px. Os 32 cenários dos temas padrão e claro passaram após ajustes de contraste.'),
('Catálogo','Capturas das views com dados sintéticos estão em output/scoreplace-2027/catalogo. A revisão manual com teclado, zoom e leitor de tela continua necessária.'),
('Continuidade','O piloto técnico favorece a evolução incremental com TypeScript e DOM nativo. Migração das demais jornadas, testes operacionais e publicação continuam pendentes. Consulte o plano central para evidências atuais.')]))
source=(Path(__file__).resolve().parents[1]/'docs'/'SCOREPLACE-2027.md').read_text()
edition=source.split('<!-- pdf-edicao-1.7 -->',1)[1].split('<!-- /pdf-edicao-1.7 -->',1)[0]
blocks=re.findall(r'^- \*\*(.+?)\*\* — (.+)$',edition,re.MULTILINE)
if len(blocks)!=4: raise ValueError('Bloco da edição 1.7 incompleto')
pages.append(('16','Medição e operação','Edição 1.7 · estado verificado em 25/12/2026',blocks))
edition18=source.split('<!-- pdf-edicao-1.8 -->',1)[1].split('<!-- /pdf-edicao-1.8 -->',1)[0]
blocks18=re.findall(r'^- \*\*(.+?)\*\* — (.+)$',edition18,re.MULTILINE)
if len(blocks18)!=4: raise ValueError('Bloco da edição 1.8 incompleto')
pages.append(('17','Estado do programa','Edição 1.8 · verificação de 25/12/2026',blocks18))
edition19=source.split('<!-- pdf-edicao-1.9 -->',1)[1].split('<!-- /pdf-edicao-1.9 -->',1)[0]
blocks19=re.findall(r'^- \*\*(.+?)\*\* — (.+)$',edition19,re.MULTILINE)
if len(blocks19)!=4: raise ValueError('Bloco da edição 1.9 incompleto')
pages.append(('18','Estado do programa','Edição 1.9 · verificação de 25/12/2026',blocks19))
edition21=source.split('<!-- pdf-edicao-2.1 -->',1)[1].split('<!-- /pdf-edicao-2.1 -->',1)[0]
blocks21=re.findall(r'^- \*\*(.+?)\*\* — (.+)$',edition21,re.MULTILINE)
if len(blocks21)!=4: raise ValueError('Bloco da edição 2.1 incompleto')
pages.append(('19','Estado do programa','Edição 2.1 · verificação de 26/12/2026',blocks21))
edition22=source.split('<!-- pdf-edicao-2.2 -->',1)[1].split('<!-- /pdf-edicao-2.2 -->',1)[0]
blocks22=re.findall(r'^- \*\*(.+?)\*\* — (.+)$',edition22,re.MULTILINE)
if len(blocks22)!=4: raise ValueError('Bloco da edição 2.2 incompleto')
pages.append(('20','Estado do programa','Edição 2.2 · verificação de 26/12/2026',blocks22))
def para(t,x,y,width,size=11.5,color=ink,leading=17):
    p=Paragraph(escape(t),ParagraphStyle('p',fontName='Helvetica',fontSize=size,leading=leading,textColor=HexColor(color)))
    _,h=p.wrap(width,800); p.drawOn(c,x,y-h); return y-h
for num,title,sub,blocks in pages:
    c.setFillColor(HexColor('#F7FAF9')); c.rect(0,0,W,H,fill=1,stroke=0)
    c.setFillColor(HexColor(accent)); c.rect(0,H-8,W,8,fill=1,stroke=0)
    c.setFont('Helvetica-Bold',10); c.drawString(44,H-39,'SCOREPLACE  /  2027')
    c.setFillColor(HexColor(ink)); c.setFont('Helvetica-Bold',27); c.drawString(44,H-85,title)
    para(sub,44,H-102,W-88,12,muted)
    y=H-145
    for label,body in blocks:
        c.setFillColor(HexColor(pale)); c.roundRect(40,y-25,W-80,26,5,fill=1,stroke=0)
        c.setFillColor(HexColor(accent)); c.setFont('Helvetica-Bold',12); c.drawString(49,y-17,label)
        y=para(body,49,y-35,W-98)-22
    if y<52: raise RuntimeError(f'Page {num} overflow {y}')
    c.setStrokeColor(HexColor('#CBDCD7')); c.line(44,42,W-44,42)
    c.setFillColor(HexColor(muted)); c.setFont('Helvetica',9); c.drawString(44,27,'Plano de evolução  |  Edição 2.2'); c.drawRightString(W-44,27,num+' / '+str(len(pages)))
    c.showPage()
c.save()
print(out)
