# 27 — Anotações (estilo Google Keep) — Fase 1 (0.2.171)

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
