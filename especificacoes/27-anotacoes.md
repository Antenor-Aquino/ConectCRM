# 27 — Anotações (estilo Google Keep) — Fase 1 (0.2.171) e Fase 2 (0.2.172)

## Objetivo
Um bloco de anotações rápidas dentro do CRM, como o Google Keep: notas soltas,
listas de verificação, cores, fixar, marcadores e imagens. Separado das notas
dos cartões (histórico de cada negócio) e do To Do (tarefas com prazo).

## Decisões
- **Cada usuário vê só as suas** (`owner_id`), como no To Do.
- **Marcadores próprios** das Anotações (`annotation_label`), separados das
  etiquetas dos cartões, também por usuário.
- **Imagens no GED**: tipo "Foto/imagem", vinculadas à anotação
  (`document_link.entity_type = 'annotation'`). Remover a imagem da anotação
  tira só o vínculo; o documento continua no GED.
- Entregue em fases: Fase 1 (esta), Fase 2 (vínculo com cartão/contato,
  lembrete, virar atividade/To Do/cartão, ditado por voz, Copiloto) e Fase 3
  (importar do Google Keep pelo Takeout).

## Tela (menu "Anotações")
- **Lateral**: Notas, os marcadores (com quantas anotações), Editar
  marcadores e Arquivo. Excluídas vão para a Lixeira do CRM (30 dias).
- **Editar marcadores** (0.2.187): criar (Enter, botão ✓ ou só clicar em
  Concluído: o nome digitado não se perde), renomear, excluir e **escolher a
  cor** (vermelho, laranja, amarelo, verde, verde-água, azul, roxo, rosa,
  marrom, cinza ou sem cor; `annotation_label.color`, migration 0052). Na
  lateral, o ícone e o nome do marcador ficam na cor escolhida; nos cartões,
  o marcador aparece com fundo e texto na cor.
- **Pesquisa** em título, texto, itens da lista, marcadores e nome das
  imagens; sem acento e com várias palavras. Com pesquisa ou marcador,
  aparecem também as arquivadas (como no Keep).
- **Grade (mosaico) ou lista**, preferência guardada no navegador.
- **"Criar uma nota…"**: abre o editor; ícones de **nova lista** e **nova nota
  com imagem**. **Fechar** ou **clicar fora** salva; vazia não é criada.
  Enter no título vai para o texto (ou para o 1º item da lista).
- **Fixadas** em cima e **Outras** embaixo; a nova entra no topo.
- **Arrastar e soltar** as anotações para mudar a ordem (nas Notas, sem
  pesquisa; dentro do mesmo grupo — fixadas com fixadas).
- **Cartão**: imagens, título, texto (links clicáveis) ou lista (até 10 itens
  abertos, marcáveis direto no cartão, e "+ N itens concluídos"), marcadores.
  Ao passar o mouse: fixar, cor, marcadores, arquivar e Mais (excluir, fazer
  uma cópia, abrir imagem no GED).
- **Editor** (abrir a anotação): título, texto ou lista, imagens (colar,
  arrastar ou escolher), cor (12 cores do Keep, com variante para o tema
  escuro), marcadores (marcar, buscar e criar), "Mostrar/Ocultar caixas de
  seleção" (texto ↔ lista, linha a linha), fixar, arquivar, excluir, cópia e
  "Editada em …". Fechar salva o que mudou.
- **Lista de verificação**: Enter cria o próximo item, Backspace no item vazio
  apaga e volta ao anterior, alça ⠿ para arrastar, concluídos embaixo (riscados,
  "N itens concluídos" abre/fecha).
- **Editar marcadores**: criar, renomear (nome único, sem diferenciar acento)
  e excluir (as anotações ficam, sem o marcador).

## Banco (migration 0050)
- `annotation` (título, texto, kind text/list, color, pinned, archived_at,
  position), `annotation_item` (texto, done, position), `annotation_label`,
  `annotation_label_link`; `document_link` refeita com `annotation` no CHECK.
- Tabelas em `DATA_TABLES` (backup) e na lixeira (`ENTITY_LABEL`, `describe`,
  `OWNED_BY` para itens e vínculos de marcador).
- RPC `annotations.*` (list, get, create, update, reorder, duplicate, delete,
  labels, labelCreate, labelRename, labelDelete). O GED confere que a anotação
  é do usuário antes de vincular arquivos.

## Testes
`tests/anotacoes.test.ts` (dono, ordem, itens, arquivar, marcadores, pesquisa,
cópia, lixeira) e `tests/anotacoesTela.test.tsx` (criar nota e lista, clicar
fora salva, vazia não cria, fixar, cor, concluir item no cartão, editar,
arquivar, filtrar por marcador).

## Fase 2 (0.2.172)
- **Vínculo** com um cartão, um contato e/ou uma organização (botão 🔗 do
  editor, busca única). Aparece como etiqueta na anotação; clicar abre o
  registro. A anotação continua só do dono.
- **Aba "Anotações" no cartão**: as anotações do usuário ligadas ao cartão
  (inclusive arquivadas), com "Criar uma nota…" que já nasce ligada a ele.
- **Lembrete** (🔔): atalhos "Mais tarde hoje 18:00", "Amanhã 08:00",
  "Próxima semana seg. 08:00" ou data e hora; opção "Avisar também pelo meu
  WhatsApp" (canal configurado em Configurações → Notificações). No horário,
  o service worker (a cada minuto, com o Chrome aberto) mostra o balão e a
  janela de aviso (Concluir = tirar o lembrete; Adiar 10 min), põe no sino e,
  se marcado, manda no WhatsApp; falha no WhatsApp vira aviso no sino.
  Clicar no aviso abre a anotação (`?anotacao=<id>`). Avisa uma vez; mudar o
  horário ou adiar vale de novo.
- **Ditado por voz** ("Gravar áudio" no editor): a IA transcreve e ajusta; no
  texto entra no fim, na lista cada linha vira um item.
- **Transformar** (menu ⋮ do editor):
  - **Criar atividade**: abre a tela da atividade com título, descrição
    (texto ou itens abertos), dia do lembrete e o vínculo da anotação;
  - **Mandar para o To Do**: texto → uma tarefa; lista → uma tarefa por item
    aberto; ligadas ao cartão/contato da anotação;
  - **Criar cartão / Criar cartões**: escolhe funil e etapa; lista → um cartão
    por item aberto (ou um só); com contato e organização do vínculo. Um
    cartão só passa a ser o vínculo da anotação.
- **Copiloto**: ferramenta `buscar_anotacoes` (texto, marcador, arquivadas),
  só das anotações do usuário, com itens abertos/concluídos, vínculo e
  lembrete.
- Banco: migration 0051 (`deal_id`, `person_id`, `organization_id`,
  `remind_at`, `reminded_at`, `remind_whatsapp`); RPC `annotations.dueReminders`,
  `annotations.snooze`, `copilot.annotations`.
