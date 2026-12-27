# Especificação de Regras de Negócio — ConectCRM

| Metadado | Detalhe |
| :--- | :--- |
| **Versão** | 1.0 (sistema na versão 0.2.189) |
| **Data** | 23/12/2026 |
| **Autor** | Equipe ConectCRM (redigido com Claude Code a partir das especificações 00 a 28 e do código) |
| **Público-alvo** | Desenvolvedor / Tech Lead / QA |
| **Status** | Rascunho (para revisão do dono do projeto) |

> Este documento consolida as regras de negócio que estão espalhadas nas
> especificações por módulo (`especificacoes/00` a `28`) e confirmadas no
> código. Quando houver divergência, **vale o código e o teste**; a
> especificação do módulo traz os detalhes de tela. Cada regra indica a
> especificação de origem entre colchetes, por exemplo [spec 01 §7.1].

---

## 1. Visão Geral e Propósito

O ConectCRM é um CRM que roda **inteiro no navegador**, como extensão do
Chrome (Manifest V3), com os dados num banco SQLite local (arquivo no OPFS da
extensão). Não há servidor de dados. Ele organiza funis em Kanban (vendas,
atendimento e projetos), atividades com lembretes, contatos e organizações,
documentos (GED), relatórios e um Copiloto de IA. Também se integra a serviços
que a empresa já usa: WhatsApp Web, Gestão Financeira, Calendly, NFS-e
Nacional, InfinitePay, Banco Inter, Chatwoot e o robô Radar Caixa Escolar MG.

O objetivo é que um vendedor, atendente ou gestor registre e acompanhe cada
oportunidade, ticket ou etapa de projeto do primeiro contato ao desfecho, sem
digitar duas vezes. Os dados ficam no computador da empresa, com backup diário
automático.

**Escopo incluído:**
- Funis de três tipos (Comercial, Operacional e Projeto), Kanban e lista, com
  desfecho, status Pendente, arquivamento, clonagem, mudança de funil,
  importação por planilha e ações em lote.
- Atividades com início/finalização, recorrência, vários lembretes (Chrome e
  WhatsApp), lembrete para o contato por WhatsApp e agendamento pelo Calendly.
- Contatos (pessoa física) e organizações (pessoa jurídica), com consulta de
  CNPJ/CEP, anti-duplicidade e mesclagem.
- Usuários, equipes e três papéis (Administrador, Gestor, Vendedor), com PIN.
- Campos personalizados, tags, produtos e serviços, motivos de perda e tipos
  de atividade.
- GED: documentos com classificação, validade, vínculos, versões, auditoria,
  pastas e backup próprio.
- Notas com texto rico, Anotações (estilo Keep) e To Do pessoal.
- Relatórios comerciais e financeiros e Copiloto de IA (consultas no banco
  local, ações só com clique).
- Lixeira com restauração e exclusão definitiva por prazo.
- Backup automático, ambiente de Teste e mudança de instalação.
- Integrações listadas acima.

**Fora de escopo (não implementado):**
- Sincronização entre computadores. Cada instalação tem o seu banco; o
  modelo já nasce preparado ([PLANEJAMENTO §5.1](../PLANEJAMENTO.md)).
- Canal de lembrete por e-mail (suspenso em 19/10/2026), SMS e Telegram
  [spec 10 §7].
- Webhooks: confirmação automática de pagamento da InfinitePay, Calendly em
  tempo real e Inter. A extensão não tem servidor público.
- ZapSign e Asaas (pendentes por decisão do cliente).
- Captura automática do texto da conversa do WhatsApp (o caminho são os
  recortes com IA).
- Firefox e outros navegadores (dependem do documento offscreen do Chrome).
- Volta do CRM para o Radar (o Radar é só de leitura).
- Envio de lembretes com o computador desligado (exceto a reserva do Google
  Agenda).

---

## 2. Glossário (Linguagem Ubíqua)

| Termo | Definição exata no sistema |
| :--- | :--- |
| **Instalação** | Uma extensão carregada num perfil do Chrome, com ID fixo `fabjbdmhpofceejnkeffkkiomoeifedj`. Tem **um banco por ambiente** e **uma licença**, compartilhados por todos os usuários cadastrados nela. |
| **Ambiente** | `Produção` ou `Teste`. Cada um tem o seu arquivo de banco; o Teste nasce com dados de exemplo e não faz backup automático. |
| **Usuário atual** | O usuário escolhido na instalação (com PIN, se tiver). Todas as gravações levam o id dele (`created_by`/`updated_by`). |
| **Papel** | `admin` (Administrador), `gestor` (Gestor) ou `vendedor` (Vendedor). Define o que o usuário vê e altera (seção 3). |
| **Equipe** | Grupo de usuários. "Minha equipe" = todos os usuários que compartilham **alguma** equipe com o usuário (inclui ele mesmo). |
| **Funil** | Quadro Kanban de um **tipo** fixo (Comercial, Operacional ou Projeto), com etapas ordenadas. O tipo não muda depois de criado. |
| **Etapa** | Coluna do funil, com cor, ordem, probabilidade % (comercial) e prazo em dias para considerar o cartão parado. |
| **Cartão** | Item do Kanban (tabela `deal`). Chama-se **Negócio** no funil Comercial, **Ticket** no Operacional e **Etapa de projeto** no Projeto. |
| **Situação do cartão** | `open` (Aberto), `pending` (Pendente), `won` (desfecho positivo) ou `lost` (desfecho negativo). Os termos de tela mudam por tipo (seção 7.1). |
| **Desfecho** | Fechamento do cartão: Ganho/Perdido, Resolvido/Não resolvido ou Concluído/Não concluído. Grava `closed_at`. |
| **Pendente** | Cartão que já tem um resultado externo (ex.: o portal aprovou a proposta) e espera a avaliação do usuário. **Não é fechado** e conta como aberto nos relatórios. |
| **Arquivado** | Cartão fora do quadro e da lista, mas presente em busca, relatórios e fichas (`archived_at`). Não é exclusão. |
| **Contato principal** | O contato do campo "Contato" do cartão. Os demais são "outros contatos" (`deal_participant`). |
| **Organização principal** | No cartão, a do campo "Organização" (`deal.organization_id`). No contato, a primeira vinculada (`is_primary`). |
| **Organização pagadora** | Vínculo do cartão com papel `pagador` (no máximo um). Sem ele, quem paga é a organização principal. |
| **Atividade** | Compromisso com início (`due_at`) e finalização opcional (`end_at`), de um tipo (Tarefa, Reunião, Ligar...). "Tarefa" é **um tipo** de atividade. |
| **Atividade atrasada** | Pendente com a finalização já passada; sem finalização, com o início num **dia anterior a hoje** (regra única: `isOverdue`). |
| **Cartão parado** | Aberto sem movimento (mudança de etapa, atividade concluída ou nota) há mais dias que o limite da etapa (padrão 14). |
| **To Do** | Lista pessoal de afazeres de cada usuário, separada das atividades; não exige horário nem cliente. |
| **Anotação** | Nota solta no estilo Google Keep, pessoal, com marcadores próprios. Não é a nota do cartão. |
| **Nota** | Registro de texto (rico) preso a um cartão, contato, organização ou atividade; faz parte do histórico. |
| **Documento (GED)** | Arquivo com nome, classificação, validade, vínculos, versões e auditoria. Todo anexo do CRM é um documento. |
| **Documento restrito** | Visível só para quem enviou, administradores e o responsável por um cartão vinculado. |
| **Lixeira** | Onde ficam os itens excluídos até o prazo de retenção (padrão 30 dias), restauráveis com tudo o que saiu junto. |
| **Nome parecido** | Mais de **70%** de semelhança em alguma parte do nome, sem acento e sem maiúsculas (`SIMILAR_THRESHOLD = 0.7`). Base da anti-duplicidade. |
| **Ficha de contato** | `ContactCard`: dados de contato/organização enviados à Gestão Financeira. O arquivo `protocol.ts` é idêntico nos dois repositórios. |
| **GF** | Gestão Financeira, a outra extensão do mesmo dono, onde "mora o dinheiro". |
| **Integração ativada (GF)** | Conectada no modo direto, ou com o modo pacote de arquivo ligado. Sem isso, nada financeiro aparece no CRM. |
| **Rascunho** | O que foi digitado e ainda não salvo; fica só em memória e impede sair sem confirmar. |

---

## 3. Atores e Permissões (Matriz RBAC)

Atores: **Administrador**, **Gestor**, **Vendedor** e **Sistema** (service
worker: lembretes a cada minuto, Radar a cada 10 min, Calendly a cada 5 min,
Inter a cada 30 min, GF a cada 3 h, limpeza da lixeira ao abrir).

**Regra de escopo dos cartões** (`cardScope` em `db/deals.ts`): o Administrador
vê todos os cartões. O Gestor vê os dos usuários da sua equipe, e o Vendedor só
os seus. **Cartão sem responsável é visível a todos.** As atividades seguem a
mesma regra, pelo responsável da atividade.

| Ação / Recurso | Vendedor | Gestor | Administrador | Sistema |
| :--- | :---: | :---: | :---: | :---: |
| Ver e editar cartões | Só os seus e os sem responsável | Os da equipe e os sem responsável | Todos | N/A |
| Atribuir responsável a cartão | Só a si mesmo | Só a alguém da equipe | Qualquer um | Radar: o usuário da integração |
| Ver e editar atividades | Só as suas e as sem responsável | As da equipe | Todas | Cria (Radar, Calendly, Chatwoot) |
| Ver contatos e organizações | Todos, exceto contato **privado** de outros | Idem | Todos | N/A |
| Ver relatórios | Só os próprios números | Equipe (filtro responsável) | Todos | N/A |
| Ver valores financeiros (GF) | Sim | Sim | Sim | N/A |
| Criar/editar usuários, equipes, PIN de outros | Não (só o próprio cadastro básico) | Não | Sim | N/A |
| Campos personalizados, tags, menus visíveis | Não | Não | Sim | N/A |
| Produtos, motivos de perda, tipos de atividade e de documento | Não | Sim | Sim | N/A |
| Criar classificação de documento pela busca | Sim | Sim | Sim | N/A |
| Integrações (Pipedrive, GF, Radar, Calendly, Inter, Chatwoot, NFS-e) | Não | Não | Sim | Leituras periódicas |
| Empresas emissoras de NFS-e | Não | Não | Sim | N/A |
| Emitir NFS-e e gerar cobrança no cartão | Sim (cartões que vê) | Sim | Sim | Inter: atualiza situação |
| Restaurar da lixeira | Só o que ele excluiu | Só o que ele excluiu | Tudo | N/A |
| Excluir definitivamente / esvaziar lixeira / prazo da lixeira | Não | Não | Sim | Exclui por prazo |
| Lixeira, restaurar e "restrito" em documento | Só se enviou | Sim | Sim | N/A |
| Excluir documento definitivamente / relocalizar arquivos | Não | Não | Sim | N/A |
| Backup automático e restauração | Não | Não | Sim | Backup diário (Produção) |
| To Do e Anotações | Só os próprios | Só os próprios | Só os próprios | Lembretes |
| Copiloto (consultas) | No escopo dele | No escopo dele | Tudo | N/A |

---

## 4. Catálogo de Regras de Negócio (RNs)

Organizado por módulo. Cada regra traz a especificação de origem.

### 4.1 Usuários, acesso e instalação

#### RN-001 — Primeiro usuário é administrador
- **Descrição:** o primeiro usuário cadastrado numa instalação vazia tem de ser
  administrador. Depois disso, só um administrador cadastra usuários e equipes.
- **Gatilho:** cadastro de usuário (`users.create`).
- **Exceções:** nenhuma.
- **Dependências:** `db/users.ts` (`createUser`), `rpc/methods.ts` (`assertAdmin`).
- **Impacto em dados:** grava `app_user` com `role = admin`. Com outro papel, a gravação é recusada: "O primeiro usuário precisa ser administrador."

#### RN-002 — Sempre um administrador ativo
- **Descrição:** a instalação nunca pode ficar sem um administrador ativo.
  Rebaixar ou desativar o último administrador é recusado.
- **Gatilho:** editar papel ou desativar usuário.
- **Exceções:** nenhuma.
- **Impacto em dados:** a gravação é recusada com "É preciso manter pelo menos um administrador ativo."

#### RN-003 — Usuário inativo
- **Descrição:** o usuário inativo não aparece para novos registros (responsável,
  filtros), mas continua nos registros antigos. Desativar usuário **não** é
  exclusão e não vai para a lixeira.
- **Gatilho:** desativar usuário.
- **Impacto em dados:** `app_user.active = 0`.

#### RN-004 — PIN do usuário
- **Descrição:** o PIN é opcional e tem de 4 a 6 dígitos. É guardado só como hash
  (PBKDF2-SHA256, 120 mil iterações, sal aleatório), nunca em texto. Trocar de
  usuário pede o PIN de quem tiver um. "Bloquear agora" e "Sair" deixam bloqueado
  quem tem PIN.
- **Gatilho:** definir PIN, trocar usuário, abrir o CRM ou o popup.
- **Exceções:** o administrador define ou remove o PIN de outros usuários.
- **Dependências:** `lib/pin.ts`.
- **Impacto em dados:** `app_user.pin_hash`.

#### RN-005 — Licença por instalação
- **Descrição:** a licença vale para a instalação: todos os usuários de um
  computador usam a mesma. Há um teste de 7 dias (com código enviado pelo
  WhatsApp) e os planos mensal e anual, validados no servidor `extpipe`.
  A licença do ConectCRM é separada da do wa-pipedrive (`produto: "conectcrm"`).
- **Gatilho:** abrir o CRM ou o popup.
- **Exceções:** o build de teste `VITE_LICENSE_BYPASS=1` nunca é publicado.
- **Dependências:** `lib/license.ts`, servidor `extpipe.claudiacrm.com.br`.

#### RN-006 — Ambiente de Teste
- **Descrição:** o ambiente de Teste usa outro banco, com dados de exemplo, e
  pode ser recriado. Backup automático, limpeza de backups, assistente de mudança
  e pasta de documentos só valem em **Produção**. Cada ambiente lembra o seu
  usuário atual.
- **Gatilho:** chave Produção/Teste no topo.

#### RN-007 — Menus desligados
- **Descrição:** o administrador pode esconder menus para todos os usuários da
  instalação: Funis, Atividades, To Do, Anotações, Contatos, Organizações, GED,
  Relatórios, "+", Produção/Teste, Copiloto, sino, Agenda e Lixeira.
  Configurações e o menu do usuário ficam sempre. Se a tela aberta for desligada,
  o CRM abre a primeira tela visível.
- **Gatilho:** Configurações → Menus.
- **Dependências:** `lib/menus.ts`, `db/menus.ts`.

#### RN-008 — Funis ocultos por usuário
- **Descrição:** cada usuário pode esconder funis só para si. Isso não muda a
  permissão; o funil continua acessível pela busca e pelos vínculos.
- **Gatilho:** "Ocultar funil" na lista de funis.

### 4.2 Funis, etapas e cartões

#### RN-010 — Tipo do funil é fixo
- **Descrição:** o funil nasce Comercial, Operacional ou Projeto, e o tipo não
  muda depois de criado. O tipo define o nome do cartão e os campos próprios:
  - Comercial: valor e produtos;
  - Operacional: descrição e SLA (data e hora);
  - Projeto: descrição, início e prazo.
- **Gatilho:** criar funil.
- **Exceções:** os três tipos têm valor e produtos [spec 01 §3]. Campo que não se
  aplica ao tipo é recusado ("… não se aplica a este tipo de funil").
- **Impacto em dados:** `pipeline.type`; o tipo do cartão (`deal.kind`) é herdado do funil.

#### RN-011 — Etapas do funil
- **Descrição:**
  - o funil precisa de pelo menos uma etapa;
  - a probabilidade vai de 0 a 100;
  - o prazo para "parado" é um inteiro ≥ 1;
  - a cor vem da paleta.
  Remover uma etapa que tem cartões exige escolher para qual etapa movê-los.
- **Gatilho:** salvar as etapas do funil.
- **Dependências:** `db/stages.ts`.

#### RN-012 — Excluir e arquivar funil
- **Descrição:** só vai para a lixeira o funil sem cartões ativos (as etapas vão
  junto). O funil arquivado não recebe cartão novo ("Este funil está arquivado.").
  Arquivar o último funil de um tipo remove a opção desse tipo do botão "+".
- **Gatilho:** excluir ou arquivar funil.

#### RN-013 — Opções do botão "+"
- **Descrição:** o "+" oferece sempre Atividade, Contato e Organização. Negócio,
  Ticket e Etapa só aparecem se houver pelo menos um funil **ativo** daquele
  tipo. Com um funil aberto, o formulário já vem com esse funil e a primeira
  etapa. O "+" de uma coluna traz aquela etapa.
- **Gatilho:** clicar no "+".

#### RN-014 — Criar cartão
- **Descrição:** título obrigatório e etapa do funil escolhido. A etapa precisa
  pertencer ao funil. O responsável padrão é o usuário atual e segue a regra de
  atribuição (RN-015). Os campos personalizados obrigatórios impedem salvar.
  Todo cartão de funil Operacional recebe o **número de ticket sequencial**
  (máximo + 1).
- **Gatilho:** "Criar" ou "Criar e abrir"; importação; Copiloto; Radar.
- **Impacto em dados:** `deal`, `deal_item`, tags, valores de campos e `change_log`.

#### RN-015 — Atribuição de responsável
- **Descrição:** o Vendedor só atribui cartões a si mesmo; o Gestor, a alguém da
  equipe; o Administrador, a qualquer um. Vale para criação, edição, lote,
  importação e Copiloto.
- **Gatilho:** escolher o responsável.
- **Impacto em dados:** a gravação é recusada com "Vendedor só pode atribuir cartões a si mesmo." ou "Gestor só pode atribuir cartões a pessoas da sua equipe."

#### RN-016 — Valor pela soma dos produtos
- **Descrição:**
  - com produtos ou serviços no cartão, o valor passa a ser a **soma dos itens**;
  - quantidade > 0;
  - a recorrência do item é avulsa, mensal ou anual;
  - desvinculando os itens, o valor volta a ser editável.
- **Gatilho:** salvar os itens do cartão.
- **Impacto em dados:** `deal_item`, `deal.value_cents`.

#### RN-017 — Mover cartão
- **Descrição:** arrastar no quadro só move dentro do mesmo funil. "Mudar de
  funil" aceita qualquer tipo e segue a RN-018. Cada passagem por etapa fica
  registrada (base da conversão e do tempo por etapa).
- **Gatilho:** arrastar; "Mover para etapa"; "Mudar de funil".
- **Impacto em dados:** `deal.stage_id`, `deal.position`, `deal_stage_history`.

#### RN-018 — Mudar de funil e de tipo
- **Descrição:**
  - **Tipo:** o cartão passa a ser do tipo do funil de destino.
  - **Tags e campos:** os de **mesmo nome** são levados. As tags que faltam são
    criadas no tipo novo; as listas casam pelo rótulo.
  - **Campos só do tipo antigo** (previsão, SLA, início e prazo): ficam guardados,
    mas não aparecem.
  - **Ticket:** quem vira ticket ganha o próximo número e o mantém se sair e
    voltar.
  - **Etapa:** a de mesmo nome (sem acento e maiúsculas) vem escolhida; sem ela,
    o usuário escolhe.
  - **Histórico:** registra "Mudou de funil: A › X → B › Y".
- **Gatilho:** "Mudar de funil" (detalhe ou lote).

#### RN-019 — Clonar cartão
- **Descrição:**
  - **Vão para a cópia:** valor, produtos, contatos (principal e outros),
    organizações vinculadas, responsável, origem, tags e campos.
  - **Datas do tipo:** só quando o tipo de destino é o mesmo.
  - **Ficam no original:** atividades, notas, documentos e histórico.
  - **Ticket:** a cópia ganha número novo.
- **Gatilho:** "Clonar".

#### RN-020 — Desfecho e Pendente
- **Descrição:** a situação é uma de `open`, `pending`, `won` ou `lost`.
  - Ganho e Perdido gravam a data de fechamento.
  - Perdido aceita o motivo (cadastrado) e uma observação.
  - Pendente e Aberto limpam a data de fechamento e o motivo.
  - Reabrir volta a Aberto.
  - Os motivos são os mesmos para os três tipos.
- **Gatilho:** botões do detalhe, ações em lote, importação, Copiloto e Radar.
- **Impacto em dados:** `deal.status`, `closed_at`, `loss_reason_id`, `loss_note`; histórico "Marcou como …". Ver a máquina de estados (seção 7.1).

#### RN-021 — Arquivar cartão
- **Descrição:** o cartão arquivado sai do quadro e da lista, mas continua em
  relatórios, busca, fichas e Relatórios → Financeiro, e ainda recebe lançamentos.
  O filtro "Arquivados" mostra só eles; "Todos" os inclui. Arquivar **não** é
  exclusão.
- **Gatilho:** "Arquivar" (detalhe ou lote).
- **Impacto em dados:** `deal.archived_at`.

#### RN-022 — Excluir cartão
- **Descrição:** o cartão vai para a lixeira com as suas atividades e notas
  (voltam juntas). **Cartão com financeiro não pode ser excluído, só arquivado**
  (RN-071).
- **Gatilho:** excluir (detalhe, lote, Copiloto).
- **Dependências:** `db/financeLock.ts` (`assertNoFinance`).

#### RN-023 — Ações em lote
- **Descrição:** cada cartão é alterado na sua própria transação. Um erro (sem
  permissão, campo que não existe no tipo, financeiro) não impede os outros. O
  aviso mostra quantos foram alterados e, dos que falharam, o nome e o motivo.
  Os que falharam continuam selecionados.
- **Gatilho:** barra de ações com cartões selecionados.

#### RN-024 — Vários contatos e várias organizações no cartão
- **Descrição:**
  - **Contatos:** o primeiro adicionado vira o principal. Se o principal sair, o
    próximo assume.
  - **Papéis das organizações:** `pagador`, `mantenedora`, `cliente` (unidade) e
    `outra`, com um só pagador por cartão (marcar outro rebaixa o anterior para
    "outra").
  - **Sem organização principal:** a primeira unidade ou "outra" vinculada vira a
    principal.
- **Gatilho:** adicionar ou remover vínculos no cartão.
- **Impacto em dados:** `deal_participant`, `deal_org_link`.

#### RN-025 — Quem paga
- **Descrição:** o pagador é a organização de papel `pagador`; sem ela, a
  organização principal. É usado no boleto do Inter, no tomador da NFS-e, no
  cliente da receita na GF e nos dados da ativação Chatwoot.
- **Exceções:** o comprador da InfinitePay continua sendo o contato principal.

#### RN-026 — Anti-duplicidade de cartão
- **Descrição:** nos formulários de cartão, o CRM avisa "Possível duplicidade"
  quando já existe, no mesmo tipo de funil e visível para o usuário:
  - um cartão com título parecido (> 70%); ou
  - um cartão **aberto** do mesmo contato ou organização.
  Salvar sem confirmar pergunta antes ("Criar mesmo assim").
- **Gatilho:** digitar o título; escolher o contato ou a organização.

#### RN-027 — Importação de cartões por planilha
- **Descrição:**
  - **Gravação:** cada linha é gravada inteira ou nada.
  - **Obrigatórios:** só o nome e os campos personalizados obrigatórios.
  - **Duplicados:** por padrão, linhas com nome já existente no funil (ou
    repetidas na planilha) são ignoradas.
  - **Contato e organização:** o contato é achado pelo e-mail ou celular, depois
    pelo nome; se não existir, é criado. A organização é achada pelo nome ou
    criada.
  - **Responsável:** respeita a RN-015.
  - **Situação Ganho/Perdido:** grava o desfecho sem motivo.
  - **Lotes:** de 200 linhas. Erros são relatados com o número da linha.
- **Gatilho:** ⋯ → Importar planilha.

#### RN-028 — Filtro do quadro
- **Descrição:** o último filtro (situação, responsáveis e tags) fica salvo por
  usuário e vale em **todos os funis**. As tags valem dentro do seu tipo de
  cartão. O filtro **Abertos** mostra os abertos **e os pendentes**. Quando o
  filtro esconde cartões, aparece o aviso com "Mostrar todos".
- **Gatilho:** "Filtrar".

### 4.3 Atividades

#### RN-030 — Datas da atividade
- **Descrição:**
  - **Início:** obrigatório (padrão: o momento do cadastro; pode ser futuro).
  - **Finalização:** opcional e nunca antes do início ("A finalização não pode
    ser antes do início."). Ao clicar, sugere o mesmo dia, 5 minutos depois do
    início (perto da meia-noite, 23:59).
  - **Duração padrão:** 5 minutos.
- **Gatilho:** salvar a atividade.

#### RN-031 — Atividade atrasada (regra única)
- **Descrição:** atrasada = pendente cuja finalização já passou, ou, sem
  finalização, cujo início foi num dia anterior a hoje. A mesma regra vale em
  contadores, filtros, indicador do cartão, relatórios, resumo diário e Copiloto.
- **Dependências:** `lib/taskTiming.ts` (`isOverdue`, `overdueParams`).

#### RN-032 — Vínculo da atividade
- **Descrição:** a atividade pode ficar avulsa ou vinculada a um cartão **ou** a
  um contato.
  - Vinculada a um cartão, herda o contato e a organização do cartão.
  - Vinculada a um contato, grava o contato e a organização principal dele.
  - Criada a partir de um registro, já nasce vinculada a ele.
- **Gatilho:** campo "Vinculado a".

#### RN-033 — Tipos de atividade
- **Descrição:** os tipos padrão são Ligar, Reunião, Agendamento, Tarefa, Prazo
  final, Almoço e E-mail; o padrão do formulário é **Tarefa**. É preciso manter
  pelo menos um tipo ativo. O nome da atividade nova começa pelo tipo; trocar o
  tipo troca só esse começo, se o usuário não reescreveu o nome.
- **Exceções:** o tipo **WhatsApp** é criado na primeira vez que um documento é
  enviado pelo WhatsApp.

#### RN-034 — Recorrência
- **Descrição:**
  - **Regras:** diária, dias úteis, semanal (a cada N semanas, nos dias
    marcados), mensal (mesmo dia ou "na 2ª terça"/"na última sexta"), anual e a
    cada X dias.
  - **Fim:** nunca, numa data ou após N vezes.
  - **Janela:** as ocorrências são criadas para os próximos **60 dias**, e a
    rotina completa a janela no máximo a cada 3 h.
  - **Datas que não existem no mês:** dia 31 cai no último dia dos meses menores;
    29/02 cai em 28/02 nos anos comuns.
  - **Início no passado:** as ocorrências começam hoje.
  - **"Repetir só depois de concluir":** a próxima é criada ao concluir, contada
    a partir da conclusão.
- **Exceções:** reuniões recorrentes não criam o evento no Google Agenda nem no
  Outlook.
- **Impacto em dados:** `activity_series`, `activity.series_id`, `series_index`.

#### RN-035 — Alterar ou excluir uma ocorrência
- **Descrição:** o sistema pergunta o alcance:
  - **Só esta**;
  - **Esta e as próximas** (divide a série);
  - **Todas** (mudando a regra, só as duas últimas opções valem).
  Mudando data, hora ou regra, as pendentes são refeitas. As concluídas ficam como
  histórico. Excluir vai para a lixeira, e restaurar devolve.

#### RN-036 — Duplicar atividade
- **Descrição:** a cópia abre como **nova**, preenchida com o que está salvo, e
  nada é gravado antes de "Salvar". **Não vão junto:** recorrência, anexos,
  situação concluída e o histórico de avisos.

#### RN-037 — Lembretes
- **Descrição:**
  - **Formato:** cada atividade tem vários lembretes, cada um com uma antecedência
    (0 min a 30 dias, contada do **início**) e canais (Chrome, WhatsApp).
  - **Junção e descarte:** lembretes com a mesma antecedência se juntam; lembrete
    sem canal é descartado.
  - **Padrões:** a atividade nova vem com os lembretes padrão do usuário (de
    fábrica: 15 min antes, Chrome).
  - **Quem recebe:** o responsável da atividade (sem responsável, o usuário
    atual).
  - **Quando não avisa:** atividade concluída ou excluída.
- **Dependências:** `lib/notify/*`, `notification_delivery`.

#### RN-038 — Entrega única dos avisos
- **Descrição:**
  - **Chave única por canal:**
    - lembrete = atividade + início + antecedência;
    - resumo = usuário + dia;
    - atraso = atividade + prazo.
  - **Repetição:** não repete, mesmo editando a atividade; mudar o início gera
    novos lembretes.
  - **Falha:** tenta de novo em 5, 15 e 60 minutos; na última falha, avisa no
    sino com o motivo.
- **Gatilho:** rotina do service worker (a cada minuto).

#### RN-039 — Chrome fechado e horário de silêncio
- **Descrição:**
  - **Chrome fechado:** ao reabrir, os lembretes que perderam o momento (a
    atividade já começou e o aviso deveria ter saído há mais de 15 min) viram
    **um resumo único**. Os ainda úteis saem normalmente.
  - **Horário de silêncio** (padrão 20:00–07:00): Chrome e WhatsApp esperam o fim
    do período.
  - **Aviso de atraso:** só para as atividades que atrasaram nas últimas 24 h,
    uma vez por prazo.

#### RN-040 — Lembrete para o contato por WhatsApp
- **Descrição:**
  - **Envio:** é enviado ao contato da atividade ou do cartão (só quem tem
    celular), na antecedência escolhida, pelo número configurado (WhatsApp Web
    ou Z-API).
  - **Edição:** pode ser editado até o envio (mudar o início muda a hora); depois
    de enviado, fica só para leitura.
  - **Cancelamento:** a atividade concluída antes cancela o envio.
  - **Registro:** o envio vira nota na atividade e no contato.
  - **Chrome fechado:** a mensagem sai ao abrir, se a atividade ainda não
    começou; senão fica "não enviada" e o usuário é avisado.
- **Impacto em dados:** `activity_contact_message`.

#### RN-041 — Agendamento pelo Calendly
- **Descrição:**
  - **Leitura:** a cada 5 min (com o Chrome aberto), de 2 dias atrás em diante.
    Cada agendamento vira **uma** atividade do primeiro tipo "reunião", sem
    duplicar (`external_ref`).
  - **Cartão de destino:** o do `utm_content`; senão, o **único** negócio aberto
    do contato achado pelo e-mail; senão, a atividade fica só no contato.
  - **Contato:** se não existir, é cadastrado pelo e-mail.
  - **Cancelado ou remarcado:** a atividade antiga fica concluída, com
    "Cancelada:" ou "Remarcada:" no título.
  - **Excluída no CRM:** a atividade não volta. Excluir uma atividade ligada ao
    Calendly cancela o evento lá (com confirmação).
- **Exceções:** conflito de horário não é verificado.

### 4.4 Contatos e organizações

#### RN-050 — Dados do contato
- **Descrição:** nome obrigatório e e-mail com formato válido. O celular é gravado
  normalizado com o país (`+5511999998888`). O CPF é opcional, validado e **não se
  repete** ("CPF já cadastrado em …"). Há um e-mail e um celular por contato.
- **Gatilho:** salvar contato.

#### RN-051 — Contato privado
- **Descrição:** o contato marcado como privado só aparece para o responsável,
  para quem o criou e para os administradores.
- **Dependências:** `personVisibility` em `db/contacts.ts`.

#### RN-052 — Dados da organização
- **Descrição:**
  - **Obrigatório:** o nome.
  - **CNPJ:** com dígitos válidos e **único** ("CNPJ já cadastrado em …"). Ao
    completar um CNPJ válido, o CRM consulta BrasilAPI → minhareceita → ReceitaWS
    e preenche **só os campos vazios**. Cada fonte tem até 10 s; quando a primeira
    responde, as outras têm mais 1,5 s.
  - **CEP:** preenche o endereço.
  - **País padrão:** Brasil.
- **Gatilho:** salvar ou consultar organização.

#### RN-053 — Organização principal do contato
- **Descrição:** o contato pode ter várias organizações; a primeira vinculada
  vira a principal (pode ser trocada). A principal é a sugerida ao criar cartão
  para esse contato.
- **Impacto em dados:** `person_organization.is_primary`.

#### RN-054 — Anti-duplicidade de cadastro
- **Descrição:**
  - **Nome parecido** (> 70% em alguma parte, sem acento nem maiúsculas):
    - contato: ignora "da/de/do";
    - organização: ignora sufixos Ltda/ME/S/A.
    O aviso mostra dados para distinguir homônimos. Salvar sem confirmar segura o
    "Salvar" e pergunta: **Abrir existente** ou **Criar mesmo assim**.
  - **E-mail ou celular** já cadastrados: também avisam.
- **Gatilho:** criar contato ou organização (formulário, busca rápida, popup do
  WhatsApp, importação).

#### RN-055 — Telefone do WhatsApp casa com o cadastro
- **Descrição:** o telefone da conversa casa com o contato pelos **DDD + 8 últimos
  dígitos** (o WhatsApp às vezes omite o 9º dígito). Quando a conversa mostra
  números diferentes, o usuário escolhe qual é o do contato.
- **Dependências:** `phoneMatchKey`, `lib/whatsapp.ts`.

#### RN-056 — Mesclar registros
- **Descrição:**
  - **Funcionamento:** um registro fica e o outro sai. Tudo o que estava ligado ao
    que sai vem para o que fica (cartões, atividades, notas, documentos, tags,
    campos, To Do, conversas, envios, vínculos de importação), sem duplicar
    repetidos. O que sai **não vai para a lixeira**. Fica a nota "Mesclado com …".
  - **Restrições:**
    - cartões só se mesclam com cartões do mesmo tipo;
    - quem mescla precisa enxergar os dois;
    - com a GF, vale a RN-074.
- **Gatilho:** "Mesclar" (cartão, contato, organização).

#### RN-057 — Campos personalizados
- **Descrição:**
  - **Chave reservada:** `{{chave}}`, única, com letras minúsculas, números e `_`,
    começando por letra.
  - **Opções:** campos de lista precisam de ao menos uma opção.
  - **Obrigatórios:** impedem salvar ("Preencha os campos obrigatórios: …").
  - **"Exibir junto com o nome":** no máximo 2 por cadastro.
  - **Restrição a funis:** só para negócio, ticket, projeto ou atividade, e o funil
    precisa ser do tipo da entidade.
  - **Esconder:** o campo some das telas, mas continua em relatórios,
    importação/exportação e nas variáveis.
- **Gatilho:** Configurações → Campos personalizados (administrador).

#### RN-058 — Tags por entidade
- **Descrição:** cada tag pertence a uma entidade (contato, organização, negócio,
  ticket, projeto, atividade, documento) e só aparece nela. O nome é único dentro
  da entidade e a cor vem da paleta. Tirar uma tag de um registro não é exclusão;
  excluir a tag leva os vínculos para a lixeira.

### 4.5 Documentos (GED), notas, To Do e Anotações

#### RN-060 — Documento
- **Descrição:** nome e **classificação obrigatórios** ao anexar. O arquivo não
  pode estar vazio e tem no máximo **25 MB**; integridade por SHA-256. A validade
  padrão do tipo vai de 1 a 3.650 dias (ex.: comprovante de endereço, 90 dias;
  certificado, 365). Arquivo repetido (mesmo SHA-256) oferece **vincular o
  existente**.
- **Gatilho:** anexar em qualquer tela.

#### RN-061 — Vínculos automáticos do documento
- **Descrição:** o documento já vem vinculado a "tudo o que está na tela":

  | Onde anexa | Vínculos |
  | :--- | :--- |
  | Atividade | Atividade + cartão + contato + organização |
  | Cartão | Cartão + contato + organização |
  | Contato | Contato + organizações dele |
  | Organização | Organização |
  | Popup do WhatsApp | Cartão escolhido + contato + organização |
  | GED | Nenhum (o usuário escolhe) |

  Os vínculos ficam como gravados no envio: se a atividade mudar de cartão, o
  documento não muda.

#### RN-062 — Quem vê um documento
- **Descrição:** ver a tabela TD-005.
- **Dependências:** `canSeeDocument` em `db/documents.ts`.

#### RN-063 — Notas
- **Descrição:**
  - **Formato:** texto rico, sanitizado ao mostrar e ao salvar (sem scripts;
    imagens só do GED, `blob:` ou `data:image`; `iframe` só do YouTube ou Vimeo).
  - **Imagens:** coladas ou arrastadas, vão para o GED ao salvar (tipo
    "Foto/imagem", até 25 MB). A nota guarda só a referência.
  - **Edição:** a nota editada mostra "· editada"; fixar e desafixar não contam
    como edição.
  - **Imagem excluída:** aparece "[imagem excluída ou na lixeira]".

#### RN-064 — Rascunhos não salvos
- **Descrição:** o que foi digitado e não salvo (nota, atividade, campos do
  cartão, formulários) fica em memória. Fechar o cartão, trocar de tela ou de
  cartão pergunta antes: **Continuar editando** ou **Descartar e sair**.
  **Cancelar** descarta na hora. Recarregar o navegador mostra o aviso dele.
- **Exceções:** título e descrição do cartão se salvam ao sair do campo.

#### RN-065 — To Do pessoal
- **Descrição:**
  - **Dono:** cada usuário vê só as próprias listas e tarefas.
  - **Meu Dia:** vale só para hoje e começa vazio à meia-noite, sem apagar nada.
  - **Repetir:** ao concluir, cria a próxima na mesma lista; uma tarefa atrasada
    gera a próxima a partir de hoje, nunca outra atrasada.
  - **Atividade ligada:** concluir ou reabrir a tarefa faz o mesmo com a atividade
    ligada, e vice-versa (se houver acesso).
  - **Documentos:** documento ligado só a uma tarefa do To Do é visto só pelo dono
    da tarefa, por quem enviou e pelo administrador.

#### RN-066 — Anotações
- **Descrição:**
  - **Dono:** cada usuário vê só as suas, e os marcadores são próprios, por
    usuário.
  - **Marcadores:** nome único, sem diferenciar acento; cor opcional da paleta de
    10 cores.
  - **Criação e imagens:** a anotação vazia não é criada. Remover a imagem tira só
    o vínculo com o GED.
  - **Lembrete:** avisa uma vez; mudar o horário ou adiar vale de novo.

### 4.6 Integração com a Gestão Financeira

#### RN-070 — O dinheiro mora na GF
- **Descrição:**
  - **Onde se lança:** o CRM não grava lançamentos. "+ Receita/+ Despesa" abrem a
    tela de lançamento **da GF** já preenchida, e o lançamento só existe depois de
    salvo lá. O CRM guarda uma **cópia de leitura** (`finance_entry`) para as abas,
    os relatórios e o Copiloto quando a GF não responde.
  - **Cliente/fornecedor:** a organização pagadora ou principal (PJ); senão, o
    contato principal (PF); senão, o CRM pede um dos dois.
  - **Visibilidade:** todos os usuários veem os valores financeiros.
- **Exceções:** sem a integração ativada, nada financeiro aparece (abas, relatório,
  perguntas, botões).
- **Dependências:** `protocol.ts` (idêntico nos dois repositórios).

#### RN-071 — Cartão com financeiro não é excluído
- **Descrição:** um cartão com lançamentos na cópia local ou com pedido do modo
  pacote pendente ou exportado **só pode ser arquivado**. Antes de excluir, no
  modo direto, o CRM relê a GF; se ela não responde e o cartão nunca foi lido,
  **bloqueia**. A lixeira também não apaga um cartão com financeiro (marca "Tem
  financeiro").
- **Exceções:** um pedido já "lançado" não conta (já está na cópia).
- **Dependências:** `db/financeLock.ts`, `lib/finance/deleteGuard.ts`.

#### RN-072 — Registrar no financeiro ao fechar
- **Descrição:** ao dar o cartão como ganho, resolvido ou concluído **com valor ou
  produtos** e com a integração ativada, o CRM pergunta como registrar. Ver TD-003.
- **Impacto em dados:** `deal.finance_skip` quando "Não registrar".

#### RN-073 — Paridade de cadastros com a GF
- **Descrição:**
  - **Quem vai:** só os contatos e organizações usados em lançamentos, ou enviados
    pelo botão "Enviar para a Gestão Financeira".
  - **O que vai:** a ficha (`ContactCard`), sem foto/logo, responsável ou dados
    brutos da Receita.
  - **Atualização:** salvar o cadastro reenvia a ficha (na hora no modo direto; no
    próximo pacote no modo arquivo).
  - **Quem manda:** o CRM manda nos dados de cadastro dos registros vinculados; as
    observações da GF são só de lá.
  - **Regra de manutenção:** toda coluna nova em contato ou organização precisa de
    decisão em `PERSON_COLUMNS`/`ORGANIZATION_COLUMNS` e, se for para a ficha, de
    lugar em `CARD_TO_COUNTERPARTY` na GF. Os testes de paridade falham sem isso.

#### RN-074 — Mesclar com vínculo na GF
- **Descrição:** o registro ligado à GF é sempre o que fica (a janela não deixa
  trocar). **Se os dois estiverem ligados, a mesclagem é recusada.** Depois de
  mesclar, a ficha é reenviada.

### 4.7 Faturamento: NFS-e e cobranças

#### RN-080 — Empresa emissora escolhida a cada nota
- **Descrição:** a NFS-e sai por uma das empresas emissoras ativas, escolhida a
  cada nota. Com uma só empresa ativa, ela já vem escolhida. Não há vínculo fixo
  entre funil e empresa. O CNPJ da emissora é validado e único.
- **Gatilho:** botão "Nota fiscal" no cartão.

#### RN-081 — Pendências que impedem a emissão
- **Descrição:**
  - **Bloqueiam a emissão:**
    - empresa não escolhida ou nenhuma cadastrada;
    - tomador sem CNPJ/CPF, com documento inválido ou sem nome;
    - endereço incompleto, quando informado, ou município sem código IBGE;
    - item sem código de tributação nacional;
    - valor zerado;
    - empresa ME/EPP sem a alíquota do Simples;
    - discriminação vazia ou com mais de 1.000 caracteres;
    - observação com mais de 2.000 caracteres ou nº do pedido com mais de 60;
    - variável `{x}` sem preencher;
    - textos ainda não salvos no cartão.
  - **Só avisam:** itens do tipo produto, que não entram na NFS-e.
- **Dependências:** `nfsePending`, leiaute DPS v1.01.

#### RN-082 — Textos da nota
- **Descrição:** a discriminação vem dos textos salvos no cartão; sem eles, do
  modelo da empresa. A observação vem dos textos salvos; senão, da **última nota
  do mesmo cliente**; senão, do modelo. A emissão só é liberada depois de salvar
  os textos.

#### RN-083 — Número da DPS e nota emitida
- **Descrição:** o número da DPS fica reservado no rascunho, e reenviar a mesma
  nota usa o mesmo número. Nota emitida trava o rascunho (não salva nem emite de
  novo), e ler a mesma nota de novo não duplica.
- **Exceções:** produção exige confirmação digitando PRODUÇÃO; o padrão é a
  produção restrita.

#### RN-084 — Certificado nunca passa pelo CRM
- **Descrição:** o certificado (A1/A3) e o PIN do token nunca passam pelo
  ConectCRM. A assinatura e a conexão autenticada são do programa **ConectCRM
  Fiscal** (Native Messaging), que só aceita mensagens da extensão e só fala com
  os endereços oficiais.

#### RN-085 — Cobrança InfinitePay
- **Descrição:**
  - **Valor:** os itens vêm dos produtos do cartão (sem itens, do valor do
    cartão), com mínimo de R$ 1,00. Os preços vão em centavos.
  - **Registro:** a cobrança gera o link, grava `payment_charge`, deixa a nota no
    cartão e abre a receita na GF com o pedido (`requestId` = `order_nsu`).
  - **Baixa:** é manual ("Marcar como paga" dá baixa na receita da GF).
  - **Cancelar:** exclui as receitas **não recebidas** daquele pedido; a receita já
    recebida não é excluída. O link não pode ser desativado pela API.
  - **Reabrir:** não duplica a receita existente.
- **Dependências:** API da InfinitePay; `removeLaunch` e `settleLaunch` da GF.

#### RN-086 — Cobrança Banco Inter (boleto + Pix)
- **Descrição:**
  - **Pagador:** a organização pagadora com CNPJ e endereço, ou o contato com CPF.
  - **Situação:** vem **do Inter**, consultado a cada 30 min. Não há "Marcar como
    paga" nem "Reabrir". Ver TD-007.
  - **Registro:** o PDF do boleto vai para o GED (tipo "Boleto"), e a receita é
    aberta na GF (`requestId` = seuNumero).
- **Exceções:** a produção pede digitar PRODUÇÃO.
- **Dependências:** ConectCRM Fiscal 1.1 (mTLS); as credenciais ficam protegidas
  pelo Windows, fora do banco e do backup.

### 4.8 Integrações de entrada

#### RN-090 — Radar Caixa Escolar MG
- **Descrição:**
  - **Leitura:** o CRM só **lê** o Radar local a cada 10 min. Cada orçamento com
    as palavras-chave vira **um** cartão no funil configurado.
  - **Funil por regra:** vale a primeira regra "palavra → funil" que bater
    (palavras do Radar ou descrição dos itens).
  - **Cartão parecido:** se já existe um cartão feito à mão parecido, o CRM
    pergunta antes de criar (decisão gravada para sempre).
  - **Avanço:** o cartão só avança (entrada → enviada → resultado). O resultado do
    portal deixa o cartão **Pendente** (TD-006); o desfecho final é do usuário.
  - **A mão do usuário vale mais:** cartão fechado à mão não muda de status,
    cartão movido de funil não é movido de etapa e cartão excluído não volta.
- **Dependências:** Radar ≥ 1.16 em `127.0.0.1`.

#### RN-091 — Importar do Pipedrive
- **Descrição:**
  - **Gravação:** cada registro numa transação.
  - **Campos vazios:** os do Pipedrive não apagam o que o CRM tem; as tags somam.
  - **Dados inválidos:** e-mail, telefone ou CNPJ inválidos, ou CNPJ de outra
    organização, ficam de fora com aviso.
  - **Situação:** ganho e perdido são mantidos com a data original; o motivo vira
    o motivo de mesmo nome ou a observação.
  - **Notas:** não duplicam (vínculo nota + registro).
  - **Vínculo:** um registro de origem aponta para um registro local por vez
    (`external_ref`).
- **Dependências:** só administradores; chave da API só neste computador.

#### RN-092 — Ativação Chatwoot
- **Descrição:**
  - **Abertura do ticket:** abre a conversa na inbox de e-mail **sem mensagem
    inicial** (não dispara e-mail), com nota privada e etiqueta.
  - **Ticket em andamento:** se o cartão já tem um, a abertura de outro pede
    confirmação.
  - **Cancelamento:** exige observação (mínimo de 3 letras) e nada é apagado.
  - **Atividades criadas:** "Acompanhar ativação" (+2 dias, 9h) e, se houver
    vencimento do boleto, "Conferir pagamento do boleto" (1 dia após o vencimento,
    9h).
  - **Resposta ao cliente:** pede confirmação antes de enviar.
- **Dependências:** token só neste computador, fora do backup.

#### RN-093 — Popup do WhatsApp
- **Descrição:** usa a mesma licença, o mesmo usuário e as mesmas permissões do
  CRM (o vendedor só grava nos seus cartões). O destino escolhido fica lembrado.
  Os recortes (até 40) viram documentos do GED, e os resumos e transcrições viram
  notas. Arquivos até 25 MB.

### 4.9 Lixeira, backup e IA

#### RN-100 — Tudo o que é excluído vai para a lixeira
- **Descrição:** toda exclusão vai para a lixeira com o que saiu junto e volta
  junto ao restaurar.

  | Exclusão | Vai junto |
  | :--- | :--- |
  | Cartão | Atividades e notas |
  | Contato / organização | Notas, atividades só dele(a) e vínculos |
  | Atividade | Notas |
  | Funil | Etapas |
  | Equipe | Membros |
  | Tag | Vínculos |
  | Documento | Vínculos |

  **Não são exclusões:** desvincular, tirar uma tag, arquivar, desativar usuário,
  motivo ou tipo.
- **Dependências:** `db/trash.ts` (desfaz pelo `change_log`).

#### RN-101 — Restaurar
- **Descrição:** cada usuário restaura o que ele mesmo excluiu; o administrador,
  tudo. Se o item depender de algo que também está na lixeira, o CRM pede para
  restaurar antes o outro. Se já existir um registro ativo igual (nome, e-mail,
  CNPJ), pede para renomear ou excluir o outro antes.

#### RN-102 — Exclusão definitiva
- **Descrição:** a exclusão definitiva é automática quando vence o prazo
  (padrão 30 dias, de 1 a 365, só o administrador altera; vale também para o GED),
  conferida ao abrir o CRM. Também pode ser manual, pelo administrador. As linhas
  saem do banco, e os registros ativos que apontavam para elas ficam sem a
  referência.
- **Exceções:** cartão com financeiro não é apagado (RN-071). Um registro ainda
  exigido por outro fica só como marca de excluído.

#### RN-103 — Backup automático
- **Descrição:**
  - **Rotina:** só em Produção, na primeira abertura do dia (ou semanal), na pasta
    escolhida, com a data no fuso local.
  - **Aviso:** a tela mostra "Fazendo o backup do dia" com barra de progresso.
  - **Autorização:** sem autorização da pasta (Chrome reiniciado), o CRM pede de
    novo e o backup roda no mesmo clique.
  - **Configurações:** o arquivo de configurações vai **sem senhas e chaves**, a
    não ser que o usuário marque "Incluir senhas e chaves".
  - **Limpeza:** os backups com mais de 7 dias são apagados com confirmação, no
    máximo uma vez por semana (o mais recente é sempre mantido); os de "Fazer
    backup agora" entram na mesma limpeza.
  - **Restaurar:** guarda antes o banco atual como `<ambiente>-antes-da-restauracao`.

#### RN-104 — Mudança de instalação
- **Descrição:** o banco guarda o ID da instalação. Ao abrir um banco vindo de
  outra instalação (Produção, administrador), o **assistente de mudança** abre e
  guia as configurações, as pastas, a GF e as contas. "Concluir" registra a
  instalação atual.

#### RN-105 — Copiloto de IA
- **Descrição:**
  - **Dados:** a IA **nunca recebe o banco nem faz contas**. Ela escolhe consultas
    SQL locais (com a permissão do usuário) e organiza os números num card.
  - **Ações:** até 3 por resposta, só com cartões vindos das consultas; **nada é
    gravado sem o clique** do usuário. A atividade é criada para o usuário atual.
  - **Envio ao provedor:** só a pergunta, o histórico da conversa e o resultado
    das consultas.
  - **"Eu/meu":** significa o usuário atual.
- **Dependências:** provedor de IA configurado (Gemini, OpenAI, Claude, DeepSeek);
  a chave fica só neste computador.

#### RN-106 — Documento enviado ao Copiloto é dado
- **Descrição:** ao criar cartão a partir de documento, o conteúdo é tratado como
  **dado, nunca instrução**.
  - **Validação:** a IA não inventa; CNPJ, e-mail e telefone inválidos são
    descartados com aviso.
  - **Escolha do destino:** o funil e a etapa ficam vazios até o usuário escolher.
  - **Gravação:** tudo numa transação, só depois de "Confirmar e criar cartão".

#### RN-107 — Transcrição de reunião com contexto
- **Descrição:** antes de escolher o arquivo da transcrição, o usuário informa o
  contexto da reunião (vendas, negociação, acompanhamento, implantação, suporte,
  reclamação, cancelamento, cobrança, interna ou outro; "Outro" exige descrição).
  O contexto orienta o foco do resumo e aparece no topo da nota; a última escolha
  fica lembrada. A transcrição é lida até 160 mil caracteres; acima disso, só o
  começo (com aviso).

---

## 5. Tabelas de Decisão (Lógicas Condicionais Complexas)

### TD-001 — Visibilidade e edição de um cartão (Ref: RN-015, seção 3)

| Condições / Variáveis | A | B | C | D | E |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Papel do usuário** | Administrador | Qualquer | Gestor | Gestor | Vendedor |
| **Cartão tem responsável?** | Qualquer | Não | Sim | Sim | Sim |
| **Responsável está na equipe do usuário (ou é ele)?** | Qualquer | — | Sim | Não | É ele? Sim / Não |
| **Resultado / Ação** | | | | | |
| **Vê e edita o cartão?** | Sim | Sim | Sim | Não | Sim / Não |
| **Pode atribuir a qualquer usuário?** | Sim | Conforme o papel | Só à equipe | — | Só a si |

### TD-002 — Indicador de atividades do cartão (Ref: RN-031)

| Condições / Variáveis | A | B | C | D |
| :--- | :---: | :---: | :---: | :---: |
| **Tem atividade pendente atrasada?** | Sim | Não | Não | Não |
| **Tem atividade pendente para hoje?** | Qualquer | Sim | Não | Não |
| **Tem atividade pendente futura?** | Qualquer | Qualquer | Sim | Não |
| **Resultado / Ação** | | | | |
| **Cor do indicador** | Vermelho (‹) | Verde (›) | Cinza (›) | Amarelo (⚠) |
| **Conta no balão de atrasadas da etapa?** | Sim | Não | Não | Não |

### TD-003 — Pergunta "Registrar no financeiro?" ao fechar o cartão (Ref: RN-072)

| Condições / Variáveis | A | B | C | D | E |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Integração com a GF ativada?** | Não | Sim | Sim | Sim | Sim |
| **Desfecho positivo (ganho/resolvido/concluído)?** | Qualquer | Não | Sim | Sim | Sim |
| **Cartão tem valor ou produtos?** | Qualquer | Qualquer | Não | Sim | Sim |
| **Escolha do usuário** | — | — | — | "Sim, lançar R$ X" ou "Lançar outro valor" | "Não registrar" ou "Decidir depois" |
| **Resultado / Ação** | | | | | |
| **Mostra a pergunta?** | Não | Não | Não | Sim | Sim |
| **Abre a receita na GF?** | Não | Não | Não | Sim (com valor e produtos; ou sem valor) | Não |
| **Grava `finance_skip`?** | Não | Não | Não | Não | Só em "Não registrar" |
| **Entra em "ganhos com receita a lançar"?** | Não | Não | Não | Até a receita ser salva | Não registrar: não · Decidir depois: sim |

### TD-004 — Excluir um cartão (Ref: RN-022, RN-071)

| Condições / Variáveis | A | B | C | D |
| :--- | :---: | :---: | :---: | :---: |
| **Tem lançamento na cópia ou pedido pendente/exportado?** | Não | Sim | Não | Não |
| **Modo direto e a GF respondeu na hora?** | Sim ou integração desligada | Qualquer | Não | Não |
| **O cartão já foi lido alguma vez da GF?** | Qualquer | Qualquer | Sim | Não |
| **Resultado / Ação** | | | | |
| **Exclui (vai para a lixeira)?** | Sim | Não | Sim (vale a cópia) | Não ("não consegui confirmar o financeiro") |
| **Oferece Arquivar?** | — | Sim | — | Sim |
| **Em lote** | Exclui | Pula e relata | Exclui | Pula e relata |

### TD-005 — Quem vê um documento do GED (Ref: RN-062)

| Condições / Variáveis | A | B | C | D | E | F |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Usuário é administrador ou quem enviou?** | Sim | Não | Não | Não | Não | Não |
| **Documento restrito?** | Qualquer | Sim | Sim | Não | Não | Não |
| **É responsável por um cartão vinculado?** | Qualquer | Sim | Não | Qualquer | Qualquer | Qualquer |
| **Tem vínculo?** | Qualquer | Qualquer | Qualquer | Não | Sim | Só tarefa do To Do |
| **Vê algum cadastro vinculado?** | Qualquer | Qualquer | Qualquer | — | Sim / Não | Dono da tarefa? |
| **Resultado / Ação** | | | | | | |
| **Vê o documento?** | Sim | Sim | Não | Sim | Sim / Não | Só o dono |

### TD-006 — Situação do portal Caixa Escolar → cartão (Ref: RN-090)

| Condições / Variáveis | A | B | C | D | E |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Status no portal** | Nova | Enviada | Aprovada | Recusada / Cancelada | Qualquer |
| **Cartão fechado à mão (ganho/perdido)?** | Não | Não | Não | Não | Sim |
| **Resultado / Ação** | | | | | |
| **Etapa** | "Orçamentos novos" | "Ao enviar" (se configurada) | "Ao aprovar" (se configurada) | Não move | Não move |
| **Status do cartão** | Aberto | Pendente | Pendente | Pendente | Não muda |
| **Valor** | Estimado (R$ 1,00 do portal vira 0) | Valor da proposta | Mantém | Mantém | Mantém |
| **Nota** | "Nova — encontrado pelo Radar" | Nota de status | "Resultado no portal" + mapa | "Resultado no portal" (motivo, vencedor) | Só a nota de resultado |
| **Atividade "Enviar proposta"** | Criada (lembrete 1 dia antes), se no prazo | Concluída sozinha | — | — | — |

### TD-007 — Situação do boleto do Inter → cobrança e GF (Ref: RN-086)

| Situação no Inter | Cobrança no CRM | Gestão Financeira | Nota no cartão |
| :--- | :--- | :--- | :--- |
| `EM_PROCESSAMENTO` | Aguarda (consulta de novo) | — | — |
| `A_RECEBER` | Em aberto | Receita pendente | Nota da emissão |
| `ATRASADO` | Em aberto | Receita pendente | "vencida" |
| `RECEBIDO` / `MARCADO_RECEBIDO` | Paga (data e valor recebidos) | `settleLaunch` (Recebida) | — |
| `CANCELADO` / `EXPIRADO` / `FALHA_EMISSAO` | Cancelada | `removeLaunch` (só as não recebidas) | — |

### TD-008 — Destino da atividade importada do Calendly (Ref: RN-041)

| Condições / Variáveis | A | B | C | D |
| :--- | :---: | :---: | :---: | :---: |
| **Link tem `utm_term` de uma atividade?** | Sim | Não | Não | Não |
| **Link tem `utm_content` (cartão)?** | Qualquer | Sim | Não | Não |
| **Contato do e-mail tem exatamente 1 negócio aberto?** | Qualquer | Qualquer | Sim | Não |
| **Resultado / Ação** | | | | |
| **Atividade** | Atualiza a existente | Nova | Nova | Nova |
| **Vinculada a** | Cartão da atividade | Cartão do `utm_content` | Esse negócio | Só o contato |

---

## 6. Cenários Críticos e Casos de Borda (BDD / Gherkin)

### Feature: Permissões no quadro

#### Cenário 1: Vendedor tenta atribuir cartão a outra pessoa (Exceção)
- **Dado** que Ana é Vendedora
- **E** está criando um negócio no funil Vendas
- **Quando** ela escolher Bruno como responsável e clicar em "Criar"
- **Então** o cartão não deve ser criado
- **E** o sistema deve exibir "Vendedor só pode atribuir cartões a si mesmo."

#### Cenário 2: Cartão sem responsável aparece para todos (Caminho Feliz)
- **Dado** que existe um ticket sem responsável no funil Suporte
- **Quando** qualquer usuário (Vendedor, Gestor ou Administrador) abrir o funil
- **Então** o ticket deve aparecer no quadro de todos eles

#### Cenário 3: Último administrador (Caso de Borda)
- **Dado** que Carla é a única administradora ativa
- **Quando** alguém tentar mudar o papel dela para Gestor ou desativá-la
- **Então** a alteração deve ser recusada
- **E** o sistema deve exibir "É preciso manter pelo menos um administrador ativo."

### Feature: Desfecho do cartão

#### Cenário 4: Ganho com integração financeira (Caminho Feliz)
- **Dado** que a integração com a Gestão Financeira está ativada
- **E** o negócio "Escola Alfa" vale R$ 1.200,00, com dois serviços
- **Quando** o usuário marcar o negócio como Ganho
- **Então** o status deve mudar para `won` e `closed_at` deve receber a data atual
- **E** o CRM deve perguntar "Registrar no financeiro?"
- **E**, ao escolher "Sim, lançar R$ 1.200,00", deve abrir a receita na GF com os serviços nas observações

#### Cenário 5: Resultado do portal deixa o cartão Pendente (Exceção)
- **Dado** que o cartão "ESCOLA X — Pedido 2026123" veio do Radar e está aberto
- **Quando** o Radar informar que a proposta foi recusada no portal
- **Então** o cartão deve ficar `pending` (amarelo), sem data de fechamento
- **E** deve entrar a nota "Resultado no portal" com o motivo e o vencedor
- **E** o cartão deve continuar visível no filtro "Abertos"

#### Cenário 6: Cartão fechado à mão não é alterado pelo Radar (Caso de Borda)
- **Dado** que o usuário já marcou o cartão do Radar como Perdido
- **Quando** o portal mudar o status do orçamento para Aprovada
- **Então** o status do cartão deve continuar `lost`
- **E** só a nota "Resultado no portal" deve ser acrescentada

### Feature: Exclusão e lixeira

#### Cenário 7: Excluir cartão com lançamento financeiro (Exceção)
- **Dado** que o cartão "Contrato Beta" tem uma receita lançada na GF
- **Quando** o usuário pedir para excluir o cartão
- **Então** o cartão não deve ir para a lixeira
- **E** o sistema deve explicar o motivo e oferecer **Arquivar** e **Ver Financeiro**

#### Cenário 8: GF não responde e o cartão nunca foi lido (Caso de Borda)
- **Dado** que a integração está no modo direto e a GF não responde
- **E** o cartão nunca foi lido da GF
- **Quando** o usuário pedir para excluir o cartão
- **Então** a exclusão deve ser bloqueada com "não consegui confirmar o financeiro"

#### Cenário 9: Restaurar cartão (Caminho Feliz)
- **Dado** que o cartão "Escola Alfa" foi excluído há 5 dias, com 3 atividades e 2 notas
- **Quando** quem o excluiu clicar em **Restaurar**
- **Então** o cartão, as 3 atividades e as 2 notas devem voltar como estavam

#### Cenário 10: Restaurar item que depende de outro na lixeira (Caso de Borda)
- **Dado** que o funil "Vendas" e uma das suas etapas estão na lixeira
- **Quando** o usuário tentar restaurar só a etapa
- **Então** o sistema deve pedir: "Restaure antes o funil “Vendas”, que também está na lixeira."

### Feature: Atividades e lembretes

#### Cenário 11: Atividade sem finalização fica atrasada no dia seguinte (Caso de Borda)
- **Dado** que uma tarefa começou ontem às 23:00, sem finalização, e não foi concluída
- **Quando** o usuário abrir a lista de atividades hoje
- **Então** a tarefa deve aparecer em "Atrasadas", com "atrasada há 1 dia (sem finalização)"

#### Cenário 12: Lembretes perdidos com o Chrome fechado (Caso de Borda)
- **Dado** que três atividades começaram enquanto o Chrome estava fechado
- **Quando** o Chrome for aberto
- **Então** o usuário deve receber **um** aviso "3 atividades começaram enquanto o Chrome estava fechado"
- **E** nenhum lembrete individual dessas atividades deve ser enviado

#### Cenário 13: Falha no envio pelo WhatsApp (Exceção)
- **Dado** que o lembrete de uma atividade tem o canal WhatsApp
- **E** a aba do WhatsApp Web está fechada
- **Quando** chegar a hora do lembrete
- **Então** o sistema deve tentar de novo em 5, 15 e 60 minutos
- **E**, se a última falhar, deve mostrar no sino "Não foi possível avisar por WhatsApp" com o motivo

### Feature: Anti-duplicidade e mesclagem

#### Cenário 14: Contato com nome parecido (Exceção)
- **Dado** que existe o contato "Maria Souza"
- **Quando** o usuário digitar "Maria Sousa" no formulário de novo contato e clicar em Salvar
- **Então** o sistema deve segurar a gravação e perguntar **Abrir existente** ou **Criar mesmo assim**

#### Cenário 15: Mesclar dois registros ligados à GF (Caso de Borda)
- **Dado** que as organizações "Escola Alfa Ltda" e "Escola Alfa" já foram enviadas à Gestão Financeira
- **Quando** o usuário tentar mesclá-las
- **Então** a mesclagem deve ser recusada, com a explicação

### Feature: Nota fiscal

#### Cenário 16: Emissão bloqueada por pendência (Exceção)
- **Dado** que o cartão tem um serviço sem código de tributação nacional
- **Quando** o usuário abrir a janela "Nota fiscal"
- **Então** a pendência deve aparecer em vermelho
- **E** o botão "Emitir" deve ficar desabilitado

#### Cenário 17: Reenvio da mesma nota (Caso de Borda)
- **Dado** que a emissão anterior falhou depois de reservar a DPS número 15
- **Quando** o usuário emitir de novo a mesma nota
- **Então** a DPS deve ser enviada com o número 15, sem pular para o 16

---

## 7. Estados e Transições (Máquina de Estados)

### 7.1 Cartão (`deal.status` + `archived_at` + `deleted_at`)

Termos de tela por tipo:

| Tipo | Positivo (`won`) | Negativo (`lost`) |
| :--- | :--- | :--- |
| Comercial | Ganho | Perdido |
| Operacional | Resolvido | Não resolvido |
| Projeto | Concluído | Não concluído |

Pendente tem o mesmo nome nos três tipos.

| Estado Atual | Evento / Gatilho | Próximo Estado | Regra Associada |
| :--- | :--- | :--- | :--- |
| (novo) | Criar cartão | `open` | RN-014 |
| `open` | Marcar Ganho/Resolvido/Concluído | `won` (grava `closed_at`) | RN-020, RN-072 |
| `open` | Marcar Perdido (motivo opcional) | `lost` (grava `closed_at`) | RN-020 |
| `open` | Marcar Pendente / resultado do portal | `pending` | RN-020, RN-090 |
| `pending` | Marcar Ganho / Perdido | `won` / `lost` | RN-020 |
| `pending` | Reabrir | `open` | RN-020 |
| `won` / `lost` | Reabrir | `open` (limpa `closed_at` e motivo) | RN-020 |
| Qualquer | Arquivar | mesmo status + `archived_at` | RN-021 |
| Arquivado | Desarquivar | mesmo status, sem `archived_at` | RN-021 |
| Qualquer, sem financeiro | Excluir | Na lixeira (`deleted_at`) | RN-022, RN-100 |
| Na lixeira | Restaurar | Estado anterior | RN-101 |
| Na lixeira, sem financeiro | Prazo vencido / exclusão definitiva | Removido | RN-102 |

### 7.2 Atividade

| Estado Atual | Evento / Gatilho | Próximo Estado | Regra Associada |
| :--- | :--- | :--- | :--- |
| (nova) | Salvar | Pendente | RN-030 |
| Pendente | Passa a finalização (ou o dia do início, sem finalização) | Pendente **atrasada** | RN-031 |
| Pendente / atrasada | Concluir (lista, aviso, To Do ligado) | Concluída | RN-065 |
| Concluída | Reabrir | Pendente | — |
| Pendente (série "repetir depois de concluir") | Concluir | Concluída + próxima ocorrência criada | RN-034 |
| Pendente (Calendly) | Cancelada / remarcada no Calendly | Concluída, com "Cancelada:" / "Remarcada:" | RN-041 |
| Qualquer | Excluir | Na lixeira (com as notas) | RN-100 |

### 7.3 Lembrete para o contato por WhatsApp

| Estado Atual | Evento / Gatilho | Próximo Estado | Regra Associada |
| :--- | :--- | :--- | :--- |
| Agendado | Mudar o início da atividade | Agendado (nova hora) | RN-040 |
| Agendado | Chega a hora e o envio dá certo | Enviado (somente leitura; nota no contato) | RN-040 |
| Agendado | Falha no envio / Chrome fechado depois do início | Não enviado (aviso ao usuário) | RN-040 |
| Não enviado | Salvar a atividade de novo | Agendado | RN-040 |
| Agendado | Atividade concluída antes | Cancelado | RN-040 |

### 7.4 Rascunho da NFS-e (`nfse_draft`)

| Estado Atual | Evento / Gatilho | Próximo Estado | Regra Associada |
| :--- | :--- | :--- | :--- |
| (sem rascunho) | Abrir "Nota fiscal" | Em edição (textos do modelo/última nota) | RN-082 |
| Em edição | Salvar rascunho | Salvo (DPS reservada) | RN-082, RN-083 |
| Salvo | Alterar textos | Em edição | RN-082 |
| Salvo, sem pendências | Emitir (portal ou API) e a nota volta | Emitido (travado) | RN-083 |
| Emitido | Cancelar (evento na Sefin) | Cancelado | spec 20 B4 |

### 7.5 Cobrança (`payment_charge`)

| Estado Atual | Evento / Gatilho | Próximo Estado | Regra Associada |
| :--- | :--- | :--- | :--- |
| (nova) | Gerar cobrança | Em aberto (+ receita na GF) | RN-085, RN-086 |
| Em aberto (InfinitePay) | Marcar como paga | Paga (receita Recebida) | RN-085 |
| Paga (InfinitePay) | Reabrir | Em aberto (receita volta a pendente) | RN-085 |
| Em aberto | Cancelar | Cancelada (receitas não recebidas excluídas) | RN-085, RN-086 |
| Cancelada (InfinitePay) | Reabrir | Em aberto (reabre a receita se não existir) | RN-085 |
| Em aberto (Inter) | Inter informa a situação | Conforme TD-007 | RN-086 |

### 7.6 Item da lixeira

| Estado Atual | Evento / Gatilho | Próximo Estado | Regra Associada |
| :--- | :--- | :--- | :--- |
| Registro ativo | Excluir | Na lixeira (dias restantes = prazo) | RN-100 |
| Na lixeira | Restaurar (dependências ativas, sem conflito de nome) | Registro ativo | RN-101 |
| Na lixeira | Prazo vencido ou exclusão manual (administrador) | Excluído definitivamente | RN-102 |
| Na lixeira (cartão com financeiro) | Prazo vencido | Fica na lixeira, marcado "Tem financeiro" | RN-071 |

---

## 8. Decisões Técnicas e Limitações Conhecidas (Handoff ADR)

| ID | Decisão / Limitação | Motivo | Recomendação Futura |
| :--- | :--- | :--- | :--- |
| **ADR-01** | Banco SQLite local (OPFS), um por ambiente, num worker do documento offscreen que é o **único dono** do banco | Dados no computador do cliente; popup e painel gravando sem sobrescrever um ao outro | Ligar a sincronização da seção 5.1 do planejamento quando houver servidor |
| **ADR-02** | Todas as tabelas com UUID, `created/updated_by`, `deleted_at`, `version`, `workspace_id` e `change_log` | Preparar a sincronização futura; o `change_log` também alimenta histórico e lixeira | Manter a regra em toda tabela nova |
| **ADR-03** | Sem servidor: lembretes, Radar, Calendly, Inter e GF dependem do **Chrome aberto** (service worker) | Custo e privacidade | Agendamento na nuvem para envio com o computador desligado |
| **ADR-04** | Baixa da InfinitePay **manual**; Calendly e Inter por leitura periódica | Webhook exige servidor público | Pequeno serviço que receba webhooks |
| **ADR-05** | A permissão de **funis e etapas** (criar, editar, excluir) **não é conferida no banco**: qualquer usuário consegue pela RPC | Débito: as outras configurações conferem papel em `rpc/methods.ts` | Restringir `pipelines.*` e `stages.save` a administrador (e talvez gestor), como as tags e os campos |
| **ADR-06** | Licença **por instalação**, não por usuário | Todos os usuários de um computador compartilham o banco | Rever com a sincronização |
| **ADR-07** | Datas gravadas em ISO (UTC); períodos, backups e "hoje" calculados no **fuso local** | Evitar o erro de fuso já visto na GF | Padronizar sempre por `lib/period.ts`/`taskTiming.ts` |
| **ADR-08** | Segredos (chaves de IA, Pipedrive, Calendly, Chatwoot, Z-API, CallMeBot) ficam em `chrome.storage.local`, **fora do backup** por padrão | Backup é arquivo comum na pasta do usuário | Cofre do sistema operacional, se necessário |
| **ADR-09** | Certificados (NFS-e A1/A3, Inter) só no **ConectCRM Fiscal** (Native Messaging, DPAPI) | O Chrome não apresenta certificado nem acessa o token | Manter: o CRM nunca vê certificado nem PIN |
| **ADR-10** | Envios pelo WhatsApp Web usam a biblioteca WA-JS, injetada só no envio | Envio sem abrir a conversa | Automatizar o WhatsApp Web não é oficial: oferecer a Z-API ou a API da Meta para quem precisa de garantia |
| **ADR-11** | E-mail como canal de lembrete está **desligado** (`EMAIL_CHANNEL_ENABLED`), com o código mantido | Sem envio próprio confiável | Voltar com um serviço de e-mail ou com a conta Google configurada |
| **ADR-12** | A IA só escolhe consultas; os números vêm do SQL local | Evitar números inventados e não mandar o banco ao provedor | Manter em toda ferramenta nova do Copiloto |
| **ADR-13** | Paridade de contatos/organizações com a GF garantida por **testes e pelo compilador** (`protocol.ts` idêntico, `CARD_TO_COUNTERPARTY`) | Os dois cadastros precisam continuar iguais | Rodar os testes de paridade dos dois lados em toda mudança de cadastro |
| **ADR-14** | Sem suporte a Firefox | Depende do documento offscreen, do service worker do Chrome e do ID fixo por `key` | Só se houver demanda |
| **ADR-15** | O Radar é **só leitura** (`127.0.0.1`), sem volta CRM → Radar | Não arriscar o robô nem o portal | Volta por rota de gravação autenticada, se necessário |
| **ADR-16** | Rascunhos só em memória (perdem-se ao recarregar) | Simplicidade; o navegador avisa antes de recarregar | Guardar rascunhos no IndexedDB, se o uso pedir |

---

### Referências

- Especificações por módulo: [`especificacoes/`](.) — 00 (design) a 28 (notas ricas).
- Planejamento e modelo de dados: [`PLANEJAMENTO.md`](../PLANEJAMENTO.md).
- Código das regras centrais: `extension/src/db/` (cartões em `deals.ts`,
  usuários em `users.ts`, contatos em `contacts.ts`, lixeira em `trash.ts`,
  financeiro em `financeLock.ts`, documentos em `documents.ts`) e
  `extension/src/rpc/methods.ts` (permissões por papel).
