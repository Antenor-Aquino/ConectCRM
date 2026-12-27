# Especificação 01 — Funis / Kanban

> Status: **em detalhamento**. Telas de referência enviadas: Novo ticket,
> Nova negociação, seletor de SLA, Criar campo personalizado.
> Todas as telas de cadastro recebidas (specs 02, 03 e 04).
> antes de iniciar o código.

## 1. Menu principal

`Funis · Atividades · Contatos · Organizações · GED · Relatórios` + botão **"+"** ·
Copiloto · Notificações · Agenda · Configurações (engrenagem).

(O antigo item "Clientes" foi dividido em **Contatos** e **Organizações**.)

## 2. Tipos de funil

Todo funil tem um **tipo**, escolhido na criação. O tipo define o nome do
item no Kanban, o formulário de cadastro e os campos próprios.

| Tipo | Item do Kanban | Campos próprios |
|---|---|---|
| **Comercial** | Negócio (negociação) | Valor (R$) e produtos/serviços |
| **Operacional** | Ticket | Descrição e SLA (data + hora) |
| **Projeto** | **Etapa de projeto** (cartão) | Descrição, data de início e prazo |

Campos comuns aos três: título/nome, funil, etapa, contato, organização,
responsável, tags, campos personalizados.

Modelo de dados: uma única tabela de itens do Kanban (`deals`), com o tipo
herdado do funil e colunas específicas (`value`, `description`, `sla_at`,
`start_at`, `due_at`)
preenchidas conforme o tipo. Assim o Kanban, filtros, histórico, atividades e
relatórios funcionam igual para todos os tipos.

### 2.1 Desfecho do cartão

No banco o status é sempre `open` / `won` / `lost`; só os termos mudam:

| Tipo | Positivo (verde) | Negativo (vermelho) |
|---|---|---|
| Comercial | **Ganho** | **Perdido** |
| Operacional | **Resolvido** | **Não resolvido** |
| Projeto | **Concluído** | **Não concluído** |

- Cartão fechado no quadro: fundo e borda verdes ou vermelhos, canto dobrado
  com ✓ / ✕, título na mesma cor e etiqueta "Ganho em 15/10/2026" (ou o termo
  do tipo) no rodapé.
- Detalhe: botões com os termos do tipo e faixa verde/vermelha com data,
  motivo e observação.
- Os mesmos termos valem no filtro do quadro ("Resolvidos", "Não
  concluídos"…), nos indicadores do funil, no histórico ("Marcou como
  resolvido"), nas fichas de contato/organização, no popup do WhatsApp, no
  copiloto e nos relatórios (ver spec 06).
- Os motivos (Configurações → Motivos de perda) são os mesmos para os três
  tipos.
- Etapas sugeridas para funis novos não terminam em "Resolvido"/"Concluído"
  (o desfecho é marcado pelos botões): operacional termina em "Em
  validação", projeto em "Entrega".

### 2.2 Tipos de funil cadastrados (0.2.190)

Além dos três tipos padrão, o administrador cadastra outros em
**Configurações → Tipos de funil** (ex.: *Licitação*, *Chamado*, *Obra*,
*Ordem de serviço*). Todo tipo cadastrado tem **por base** um dos três padrão
e funciona igual a ele: campos próprios (valor e produtos; descrição e SLA;
início e prazo), número de ticket, desfecho (Ganho/Perdido, Resolvido/Não
resolvido, Concluído/Não concluído), tags, campos personalizados, relatórios,
financeiro (Gestão Financeira, cobrança, nota fiscal) e permissões. **Muda só
o nome do cartão** nas telas.

- **Cadastro:** nome do cartão no singular (até 40 caracteres), artigo
  (*a* → "Nova licitação"; *o* → "Novo chamado") e o tipo padrão de base. O
  nome não se repete (sem diferenciar acento e maiúsculas) e não pode ser o de
  um tipo padrão (Comercial, Operacional, Projeto, negócio, ticket, etapa).
  A tela mostra a prévia ("Nova ordem de serviço · desfecho: Resolvido /
  Não resolvido").
- **Quem altera:** só administradores (os demais veem a lista).
- **Base:** só muda enquanto nenhum funil usa o tipo.
- **Excluir:** vai para a lixeira; tipo usado por algum funil (mesmo
  arquivado) não pode ser excluído — troque antes o tipo desses funis.
- **Novo funil:** o campo *Tipo* lista os três padrão e, dentro de cada um,
  os tipos cadastrados com essa base ("Licitação — com base em Comercial").
- **Editar funil:** o tipo padrão continua fixo (P5); o funil pode trocar
  entre os tipos cadastrados de **mesma base** (ou voltar ao padrão). Só os
  textos mudam; cartões, campos e histórico ficam como estão.
- **Textos:** no funil de um tipo cadastrado, o formulário é "Nova
  licitação", o título "Título da licitação", o "+" da coluna "Nova
  licitação em …" e o selo do quadro mostra "Licitação". Siglas (ex.: "OS")
  ficam como foram escritas.
- **Lista de funis:** agrupada por tipo — cada tipo padrão seguido dos tipos
  cadastrados com essa base, com a base ao lado do nome do grupo.
- **Botão "+"** (seção 3) e **popup do WhatsApp:** uma opção por tipo
  cadastrado com funil ativo, com a base entre parênteses ("Licitação
  (Comercial)"). A opção padrão (ex.: "Negócio (Comercial)") só aparece se
  houver funil ativo **sem** tipo cadastrado. O formulário lista só os funis
  do tipo escolhido.
- **Mudar de funil, lote e importação** seguem a base: entre funis de mesma
  base o cartão não muda de tipo (campos e tags são os mesmos).

Modelo de dados: tabela `card_type` (nome, gênero, `base_type`) e
`pipeline.card_type_id` (migration 0053). `pipeline.type` e `deal.kind`
continuam sendo os da base, então consultas, relatórios e regras não mudam.

## 3. Botão "+" (cadastro rápido)

Os cartões aparecem com o tipo do funil: **Negócio (Comercial)**, **Ticket
(Operacional)** e **Etapa (Projeto)**. Os três tipos têm **Valor** e
**produtos/serviços** no mesmo padrão do negócio (com produtos, o valor é a
soma); os campos Valor e Produtos também podem ir para o cartão do quadro.

Menu suspenso com as opções abaixo. As opções de item de funil **só aparecem
se existir pelo menos um funil ativo daquele tipo**.

| Opção | Aparece quando |
|---|---|
| Atividade | sempre |
| Contato | sempre |
| Organização | sempre |
| Negócio | existe funil **Comercial** |
| Ticket | existe funil **Operacional** |
| Etapa (cartão de projeto) | existe funil **Projeto** |

Exemplos:
- Só funis comerciais → Atividade, Contato, Organização, Negócio.
- Comercial + Operacional → Atividade, Contato, Organização, Negócio, Ticket.

Comportamento:
- Se o usuário está com um funil aberto, o formulário já vem com **esse funil
  e a primeira etapa** selecionados (quando o tipo combina).
- O **"+" tracejado de uma coluna** do Kanban abre o formulário do tipo do
  funil já com aquele funil e **aquela etapa**.
- Arquivar o último funil de um tipo remove a opção do menu.

## 4. Formulário "Nova negociação" (funil Comercial)

Modal com rolagem interna, botão ✕ no topo.

| Seção | Campo | Regra |
|---|---|---|
| — | **Nome da negociação** * | Placeholder "Ex.: Proposta de licenças 2026" |
| VALOR | Valor (R$) | Máscara de moeda pt-BR, padrão R$ 0,00 |
| | **+ Adicionar** | Abre a seleção de produtos/serviços (quantidade, preço, desconto). Com produtos, o valor passa a ser a soma dos itens (editável manualmente se o usuário desvincular) |
| FUNIL | Funil | Lista **somente funis Comerciais** |
| | **Etapa** * | Etapas do funil escolhido, com a bolinha de cor; muda ao trocar o funil |
| RELACIONAMENTO | Contato | Busca por **nome, telefone ou e-mail**; opção de criar novo contato a partir da busca |
| | Organização (opcional) | Botão tracejado **"Vincular ou criar organização"**; ao escolher o contato, sugere a organização dele |
| MAIS DETALHES | Responsável | Ver seção 7 |
| | Tags | Ver seção 8 |
| | Campos personalizados | Campos da entidade "Negócio" (ver seção 9) |

Botões: **Criar e abrir** (salva e abre o detalhe do negócio) · **Criar**
(salva, fecha e o cartão aparece na coluna).

## 5. Formulário "Novo ticket" (funil Operacional)

| Seção | Campo | Regra |
|---|---|---|
| — | **Título do ticket** * | Placeholder "Ex: Falha no acesso do cliente" |
| TICKET | Descrição | Texto longo — "Descreva o problema, solicitação ou contexto do ticket" |
| | SLA | Data **e hora** (seção 6) |
| FUNIL OPERACIONAL | Funil | Lista **somente funis Operacionais** |
| | **Etapa do ticket** * | Com bolinha de cor |
| RELACIONAMENTO | Contato / Organização | Igual à negociação |
| MAIS DETALHES | Responsável, Tags, Campos personalizados | Inicialmente recolhido no link **"+ Mais detalhes (responsável, tags e campos personalizados)"**; ao clicar, a seção abre e o link some |

Botões: **Criar e abrir** · **Criar**.

Observação: no mockup da negociação a seção "Mais detalhes" aparece aberta e
no ticket aparece recolhida. Proposta: **mesmo comportamento nos dois** —
recolhida por padrão, abrindo automaticamente se houver campo personalizado
obrigatório ou marcado como "Sempre mostrar".

## 5.1 Formulário "Nova etapa" (funil Projeto)

Sem mockup próprio; segue o padrão dos outros dois:

| Seção | Campo | Regra |
|---|---|---|
| — | **Título** * | |
| PROJETO | Descrição | Texto longo |
| | Início / Prazo | Datas (seletor da atividade) |
| FUNIL DE PROJETO | Funil | Lista **somente funis de Projeto** |
| | **Etapa** * | Coluna do funil, com bolinha de cor |
| RELACIONAMENTO | Contato / Organização | Igual à negociação |
| MAIS DETALHES | Responsável, Tags, Campos personalizados | Recolhido por padrão |

Obs.: no menu "+" e no formulário, o cartão de projeto se chama
**"Etapa"**; a coluna do quadro continua sendo a "etapa do funil".

### 5.2 Cartão parecido (anti-duplicidade)

Nos três formulários, o CRM avisa "Possível duplicidade" quando já existe,
no mesmo tipo de funil e visível para o usuário:

- cartão com **título parecido** (mais de 70% em alguma parte, sem acento —
  mesma regra de contatos, spec 03); ou
- cartão **em aberto do mesmo contato ou organização** escolhidos.

Cada item mostra funil › etapa, situação, contato e organização, com o botão
**Abrir** (no popup: **Usar este**, vira o destino). Salvar sem confirmar
pergunta antes de criar (**Criar mesmo assim**).

## 6. Seletor de SLA (data e hora)

- Campo com ícone de calendário; ao clicar abre um painel com:
  - Calendário mensal (Dom–Sáb), navegação `«  ‹  2026 Out  ›  »`
    (ano anterior, mês anterior, próximo mês, próximo ano), dia de hoje
    destacado, dias de outros meses em cinza.
  - Duas colunas roláveis à direita: **horas (00–23)** e **minutos (00–59)**.
  - Rodapé: **Agora** (preenche data/hora atuais) e **OK** (habilitado após
    escolher a data).
- Exibição no campo: `dd/mm/aaaa hh:mm`, fuso local.
- Também é possível digitar a data/hora direto no campo.
- **Decisão:** o SLA usa este seletor; atividades usam o seletor próprio
  (spec 02). Os dois coexistem.

## 7. Responsável

- Lista de **usuários do sistema e vendedores** (cadastros da Fase 3).
- Sempre exibe o tipo ao lado do nome: **"Antenor (vendedor)"**,
  "Maria (gestor)", "João (administrador)". Tipos: **Administrador, Gestor,
  Vendedor**.
- Padrão: o usuário atual.
- Usuários inativos não aparecem para novos registros (mas continuam nos
  registros antigos).

### 6.0 Cabeçalho das etapas e recolher

- O nome da etapa aparece numa "pílula" na cor da etapa (texto branco),
  com a quantidade entre parênteses e o valor total ao lado: **Contato (1) -
  R$ 200,00** (o valor sempre no comercial; nos outros tipos quando há valor).
  Quando os cartões da etapa têm atividades atrasadas, um **relógio com um
  balão vermelho** mostra quantas são (soma de todos os cartões; concluídas e
  futuras não contam). No topo da coluna: **⋮** abre "Editar funil e etapas"
  e **‹** recolhe a etapa.
- Em "Novo funil" e "Editar funil", a **Prévia no quadro** mostra os nomes
  com as cores escolhidas antes de salvar.
- Etapa recolhida mostra nome, quantidade, o relógio de atrasadas e **valor total** (na vertical),
  numa coluna da largura do texto (não uma faixa larga).
- A pílula tem folga nas laterais; quantidade de cartões e valor em negrito.

- Cada coluna do quadro tem o botão **‹ Recolher etapa** no topo: a etapa
  vira uma coluna estreita com o nome na vertical e a quantidade; clicar
  nela expande. Dá para arrastar um cartão para uma etapa recolhida.
- Na linha da pesquisa, **Recolher etapas** recolhe todas (para expandir só
  as necessárias); com alguma recolhida, o botão vira **Expandir etapas**.
- As etapas recolhidas ficam lembradas por funil e usuário.

### 6.0.1 Indicador de atividades no cartão

No rodapé de cada cartão em aberto, ao lado do responsável:

| Cor | Situação |
|---|---|
| Vermelho (‹) | Alguma atividade pendente **atrasada** |
| Verde (›) | Atividade para **hoje** (sem atrasadas) |
| Cinza (›) | Só atividades **futuras** |
| Amarelo (⚠) | **Nenhuma** atividade pendente |

O clique (sem abrir o cartão) mostra um painel com as atividades pendentes,
atrasadas primeiro: tipo, nome, prazo e responsável, com os botões
**Concluir** (verde) e **Abrir** (abre a atividade). No rodapé, **Agendar
uma atividade** abre "Nova atividade" já vinculada ao cartão. A lista do
painel rola sem fechá-lo; rolar o quadro, clicar fora ou Esc fecha.

### 6.1 Visão em lista

Botões **Quadro / Lista** ao lado do nome do funil (a escolha fica lembrada).
A lista mostra uma linha por cartão com os mesmos filtros, visão e busca do
quadro:

- Título (sempre, fixo à esquerda; verde/vermelho com o desfecho quando
  encerrado) e as colunas escolhidas em **Personalizar colunas**: busca,
  visíveis com ordem (↑/↓), demais campos por grupo (negócio, contato,
  organização e campos personalizados), **Colunas padrão**, Cancelar e
  Salvar. Colunas lembradas por funil e usuário. Padrão: Etapa, Valor
  (comercial) / SLA (operacional) / Início e Prazo (projeto), Organização,
  Contato, Responsável e Próxima atividade.
- Clique no cabeçalho ordena (crescente, decrescente, original); vazios no
  fim. Próxima atividade atrasada em vermelho.
- Quantidade e soma no topo; clique na linha abre o cartão.

### 6.2 Detalhe do cartão: painel ou tela cheia

O detalhe abre como painel lateral (até 1100 px) ou em **tela cheia** (botão
⤢ ao lado do ✕): ocupa a área do quadro/lista, mantendo a lista de funis; ao
fechar, volta ao quadro. A escolha fica lembrada. As duas colunas do
detalhe se ajustam à largura do painel (estreito: uma coluna só, sem
rolagem lateral).

**Anterior / Próximo** (0.2.165): abaixo do ✕, os botões **‹ Anterior** e
**Próximo ›** com a posição ("3 de 27") abrem o cartão vizinho sem voltar ao
quadro, na ordem em que os cartões aparecem com os filtros, a busca e a
ordenação de agora. No quadro, a ordem é etapa por etapa, de cima para baixo
(com "atrasadas primeiro", se ligado). Na lista, é a ordem das linhas, com a
coluna escolhida para ordenar. Nas pontas, o botão fica desativado. Com rascunho
não salvo, pergunta antes, como ao fechar. Cartão aberto fora do quadro (busca
global, popup) não mostra os botões.

### 7.0 Editar contato, organização e responsável pelo cartão

No detalhe do cartão, o **nome** do contato e da organização é um link: o
clique abre o formulário de edição do cadastro por cima do cartão; ao salvar,
o cartão já mostra os dados novos. Para trocar o vínculo, ⇆ abre a busca; ✕
tira o vínculo. Ao lado do responsável, o lápis abre o cadastro do usuário
(administrador edita qualquer um; os demais, só o próprio).

## 7.1 Permissão por tipo de usuário

- **Administrador:** vê e edita todos os cartões.
- **Gestor:** vê e edita os cartões da(s) sua(s) equipe(s).
- **Vendedor:** vê e edita só os seus cartões.
- Cartões sem responsável ficam visíveis a todos.
- Vendedor só atribui cartões a si mesmo; gestor, a alguém da equipe.
- As visões *Fluxo geral / Meu fluxo / Minha equipe* filtram dentro do que
  o usuário pode ver.

## 8. Tags

Novo cadastro em **Configurações → Tags**:
- Nome, cor, ativo.
- **Separadas por entidade**: cada tag pertence a uma entidade (Contato,
  Organização, Negócio, Ticket, Projeto) e só aparece nos formulários dela.
- No formulário: campo de múltipla seleção com busca, mostrando as tags
  como "chips" coloridos; opção de criar tag nova direto no campo (só para
  administradores — a confirmar).
- Filtro por tags no Kanban.
- **Busca** (0.2.44): campo no topo da tela, sem diferenciar acentos e
  maiúsculas. Filtra a aba aberta e mostra, em cada aba, quantas tags batem.
  A aba **Todas** lista as tags de todos os tipos de cadastro, com o tipo ao
  lado (busca geral); editar, ativar e excluir funcionam nela também. Criar
  tag continua dentro da aba do tipo.

## 9. Campos personalizados

Novo cadastro em **Configurações → Campos personalizados** (lista + modal
"Criar campo personalizado"):

| Campo | Regra |
|---|---|
| Nome do campo | Obrigatório |
| Descrição | Texto de ajuda exibido no formulário |
| Tipo de campo | Texto (padrão), texto longo, número, moeda, data, data e hora, sim/não, lista, lista múltipla, telefone, e-mail, URL, usuário, contato, organização. Tipos "lista" abrem o cadastro de opções |
| Entidade | Contato (padrão), Organização, Negócio, Ticket, Projeto, Atividade, Produto |
| Chave reservada | Placeholder `{{chave}}` — gerada automaticamente a partir do nome (ex.: "Data de nascimento" → `{{data_de_nascimento}}`), editável, **única**. Usada no chat/WhatsApp para ser substituída pelo valor do campo |
| Sempre mostrar | O campo aparece fora do "Mais detalhes" e fica visível no detalhe mesmo vazio |
| Esconder | Não aparece nas telas; continua em relatórios, importação/exportação e na chave do chat |
| Obrigatório | Impede salvar sem preencher |
| Exibir junto com o nome | (0.2.58) O valor aparece ao lado do nome do registro: "Maria José - Diretora", "AEB Sistemas - Saúde"; no título do cartão (quadro, lista e detalhe), na atividade e no produto. **No máximo 2 por cadastro** (o terceiro é recusado com aviso). Sim/Não marcado mostra o nome do campo ("Decisor"). Aparece nas listas de contatos/organizações/produtos/atividades, nas fichas, nos campos Contato/Organização do cartão e na busca desses campos; o nome em si não muda (edição e mensagens usam só o nome) |

Proposta adicional: restringir o campo a **funis específicos** (ex.: campo
"Curso" só no funil Matrículas 2024).

Dados: `custom_fields` ganha `description`, `placeholder_key` (única),
`always_show`, `hidden`, `required`, `pipeline_ids`.

### 9.1 Categorias de campos (0.2.37)

- Cada entidade pode ter **categorias** (ex.: em Contato, "Dados
  profissionais" e "Dados pessoais"). Em Configurações → Campos
  personalizados: **Nova categoria**, renomear, excluir (os campos ficam sem
  categoria, nada se perde), subir/descer, "+" para criar um campo já na
  categoria e um seletor de categoria em cada campo. Na janela do campo, o
  campo **Categoria** (com "Nova").
- Nos cadastros (contato, organização, cartão, tarefa) os campos aparecem
  **agrupados por categoria**, com o nome da categoria como título: primeiro
  os sem categoria, depois as categorias na ordem definida. Sem categorias,
  todos ficam juntos como antes.
- Dados: tabela `custom_field_group` (entidade, nome, ordem) e
  `custom_field.group_id`.

## 10. Configuração de funis e etapas

Em **Configurações → Funis** (e pelo menu ⋯ do quadro):
- Criar/editar funil: nome, **tipo** (Comercial / Operacional / Projeto),
  ícone, ordem, ativo/arquivado.
- Etapas: nome, cor, ordem (arrastar), probabilidade % (comercial), prazo
  em dias para considerar o item parado.
- Excluir etapa com itens: pede para mover os itens para outra etapa.
- **Filtrar** do quadro (status, responsável, tags): o último filtro escolhido
  fica salvo por usuário e vale em **todos os funis de todas as categorias**
  (também ao reabrir). As tags são de cada tipo de cartão: a tag de negócio
  escolhida vale nos funis comerciais; nos outros tipos, as tags deles. Ao lado do
  botão aparecem a quantidade e as opções ativas, ex.: "Filtrar (3) Todos ·
  Antenor · Teste" (o status aparece sempre, inclusive "Abertos").
- Quando o filtro de responsáveis/tags esconde cartões do funil (com a mesma
  situação e pesquisa), aparece acima do quadro: "1 cartão não aparece por
  causa do filtro (Antenor · Teste). Mostrar todos" — o botão limpa
  responsáveis e tags.
- Lista de funis (tela Funis e seletores): agrupada por categoria —
  **Comercial**, **Projeto**, **Operacional** (título em negrito com uma linha
  abaixo) — e, dentro de cada uma, por nome.

## 10.1 Campos do cartão (por funil)

Editar funil → aba **Cartão** (ajuste da avaliação 1). Cada funil escolhe
quais campos aparecem nos seus cartões e em que ordem, com prévia ao vivo
no cartão mais recente do funil.

- O **título** aparece sempre; o **valor** fica no topo à direita e o
  **responsável** no rodapé; os demais seguem a ordem da lista.
- Campos disponíveis:
  - **Negócio:** valor, produtos e serviços, probabilidade da etapa, previsão
    de fechamento, SLA (operacional), início e prazo (projeto), descrição,
    dias na etapa, próxima atividade, atividades concluídas, quantidade de notas,
    tags, responsável, origem, criado em;
  - **Contato:** nome, telefone, e-mail;
  - **Organização:** nome, cidade/UF, CNPJ, segmento, telefone;
  - **Campos personalizados** do cartão (os do funil), do contato e da
    organização.
- Campo sem valor não aparece no cartão. Datas vencidas (SLA, prazo,
  previsão, próxima atividade) ficam em vermelho.
- Até 12 campos. **Restaurar padrão** volta ao cartão original (valor,
  contato e responsável; no operacional, SLA; no projeto, prazo).

## 10.1.0 Abas do detalhe, número do ticket e pesquisa geral

- Abas do detalhe do cartão com a quantidade num balão verde: **Histórico (n)**,
  **Notas (n)**, **Atividades (n)** e **Documentos (n)**; em Atividades, um
  segundo balão **vermelho** com as atrasadas (só quando há).
- **Número do ticket**: todo cartão de funil Operacional recebe um número
  sequencial, mostrado no canto superior direito do detalhe, abaixo do X:
  "Ticket: 123". Os tickets existentes são numerados na ordem de criação; um
  cartão que vira ticket (Mudar de funil) recebe o próximo número e o mantém se
  sair e voltar; a cópia de um ticket ganha número novo. A pesquisa do funil
  aceita "123", "#123" ou "Ticket: 123".
- **Pesquisa geral** na barra superior (Ctrl+K ou "/"): cartões (título,
  contato, organização e número do ticket), contatos, organizações, atividades,
  notas e documentos, respeitando as permissões. Setas e Enter escolhem; o
  resultado abre o cartão no funil, o contato, a organização, a atividade ou a
  prévia do documento. Em telas menores que 1536 px aparece só a lupa.

## 10.1.1 Mudar o cartão de funil e clonar

- No detalhe do cartão, o nome do funil (⇄) abre **Mudar de funil**: lista
  os funis de **todos os tipos**, agrupados por categoria.
- Mudando de tipo (negócio ↔ ticket ↔ etapa de projeto), o cartão passa a ser
  do tipo do funil de destino; tags e campos personalizados de **mesmo nome**
  são levados (tags que faltam são criadas no novo tipo; listas pelo rótulo da
  opção). Os campos só do tipo antigo (previsão de fechamento, SLA,
  início/prazo) ficam guardados, mas não aparecem. Arrastar no quadro continua
  só dentro do funil.
- **Clonar** (botão no detalhe): nome da cópia e funil de destino (o atual ou
  outro, de qualquer tipo), com as mesmas regras de etapa. Vão para a cópia
  valor, produtos, contato, organização, responsável, origem, tags e campos
  personalizados; as datas do tipo só quando o tipo é o mesmo. Atividades,
  notas, documentos e histórico ficam no original. A tela abre a cópia.
- Se o funil de destino tiver uma etapa com o **mesmo nome** (sem diferença de
  acento/maiúsculas), ela já vem escolhida; senão o usuário escolhe a etapa.
- Depois de mudar, a tela abre o funil de destino com o cartão aberto. O
  histórico registra "Mudou de funil: Vendas › Proposta → Parcerias › Proposta"
  (com "(agora ticket)" quando o tipo muda).

## 10.1.2 Importar cartões por planilha (de-para)

- No quadro, **⋯ → Importar planilha…** importa cartões (negócios, tickets ou
  etapas de projeto) de um Excel (.xlsx) ou CSV para o funil aberto. A
  primeira linha tem os nomes das colunas. **Baixar planilha modelo** gera um
  .xlsx com as colunas do funil, incluindo os campos personalizados.
- **1. De-para das colunas**: para cada campo do cartão (nome, etapa,
  situação, valor, responsável, contato, e-mail e celular do contato,
  organização, previsão de fechamento / SLA / início e prazo conforme o tipo,
  origem, tags, descrição e os campos personalizados do funil) o usuário
  escolhe a coluna da planilha. O sistema sugere pelo cabeçalho, sem
  diferença de acento/maiúsculas ("Negócio", "Fase", "Vendedor", "Cliente",
  "Empresa"...), e mostra o valor da primeira linha como exemplo. Só o nome é
  obrigatório, além dos campos personalizados obrigatórios.
- **2. De-para dos valores**: para as colunas de etapa, situação,
  responsável e campos de lista/múltipla escolha, cada valor diferente da
  planilha aparece com o número de linhas e o destino escolhido. O destino é
  sugerido pelo nome (etapa de mesmo nome; "Ganho/Vendido/Fechado",
  "Perdido/Cancelado", "Resolvido", "Em andamento"...; usuário pelo nome ou
  e-mail; opção pelo rótulo). Valores não reconhecidos ficam destacados e
  vão para o padrão: a etapa escolhida em "Etapa para linhas sem etapa"
  (primeira etapa), Aberto, quem importa, ou campo vazio.
- Cada linha é gravada por inteiro ou nada (transação):
  - contato achado pelo e-mail ou celular, depois pelo nome; se não existir,
    é criado. Organização achada pelo nome ou criada, e vinculada ao contato;
  - tags separadas por ";" ou ","; as que não existem são criadas no tipo do
    cartão;
  - valores como "R$ 1.500,00", "1500,5" ou "1,500.00"; datas em dd/mm/aaaa
    (ou datas do próprio Excel); no CSV o texto é lido como está (01/02/2026 é
    1º de fevereiro);
  - responsável respeita as permissões (vendedor só a si, gestor à equipe);
  - situação Ganho/Perdido grava o desfecho sem motivo; tickets recebem o
    número sequencial normalmente.
- Por padrão, linhas cujo nome já existe no funil (inclusive repetidas na
  própria planilha) são **ignoradas**; a opção pode ser desmarcada.
- Importa em lotes de 200 com o progresso na tela. O resumo mostra quantos
  cartões foram criados, os ignorados e os erros com o **número da linha** da
  planilha e o motivo.

## 10.1.3 Seleção de cartões e ações em lote (0.2.37)

- **Selecionar**: caixa no canto do cartão (aparece ao passar o mouse; com
  algum selecionado, fica visível e clicar no cartão marca/desmarca), caixa
  no cabeçalho da etapa (todos da etapa) e, na lista, caixa por linha e no
  cabeçalho (todos). Esc limpa. A seleção some ao trocar de funil, de
  situação, de visão ou de modo.
- Com seleção, a barra de ferramentas vira a **barra de ações**: quantidade,
  "Selecionar todos (N)", soma dos valores e:
  - **Mover para etapa** (do funil aberto);
  - **Mudar de funil** — qualquer funil, de qualquer categoria; usa a etapa
    de mesmo nome quando existe (opção) e, para os demais, a etapa escolhida;
    mudar de categoria segue as regras de 10.1.1 (tipo, tags e campos);
  - **Responsável** (respeita as permissões: vendedor só a si, gestor à
    equipe);
  - **Ganho / Perdido** (motivo e observação) e **Reabrir**, conforme a
    situação dos selecionados;
  - **Mais**: adicionar ou remover tags, **atualizar campo** (previsão,
    SLA, início, prazo, origem ou campo personalizado do funil; em branco
    apaga), **adicionar contato** (vira principal onde não há; nos demais,
    "outros contatos"), **agendar atividade** (a mesma em cada cartão, para o
    responsável de cada um ou para mim), **exportar para Excel**,
    **arquivar/desarquivar** e **excluir** (com confirmação).
- Cada cartão é alterado na sua transação: um erro (sem permissão, campo
  que não existe no tipo…) não impede os outros. O aviso mostra quantos
  foram alterados e, dos que falharam, o nome e o motivo (eles continuam
  selecionados).
- **Arquivar** (também no detalhe do cartão): o cartão sai do quadro e da
  lista, mas continua nos relatórios, na busca e na ficha do contato; o
  filtro de situação ganhou **Arquivados** (só eles) e **Todos** passa a
  incluí-los. O cartão arquivado aparece em **amarelo** com uma tarja no
  canto superior direito com o símbolo de arquivo (no lugar do canto de
  ganho/perdido; a dica mostra a data). Na lista, a linha fica amarela com
  o selo "Arquivado". O detalhe mostra a faixa amarela "Arquivado em …" e o
  botão **Desarquivar**. O histórico registra.

## 10.1.4 Vários contatos no cartão (0.2.37)

- O cartão tem o **contato principal** (campo Contato) e **outros
  contatos** (decisor, financeiro, técnico…), no detalhe e na criação do
  cartão: adicionar (buscar ou criar), abrir o cadastro, WhatsApp/e-mail,
  **tornar principal** (o atual vai para "outros") e remover (saindo o
  principal, o próximo assume). Sem principal, o primeiro adicionado vira o
  principal.
- No quadro o contato aparece como "Ana Souza +2". A busca do quadro acha o
  cartão por qualquer contato; a ficha de cada contato lista o cartão.
  Clonar leva os outros contatos. O histórico registra "Adicionou/Removeu o
  contato …".
- Dados: `deal_participant` (já existia) com `person_id`.

## 10.2 Detalhe do negócio: produtos e histórico

- Com produtos/serviços no negócio, o resumo aparece logo abaixo do valor:
  produto/serviço, quantidade, preço unitário, desconto e total (com linha
  de total quando há mais de um item). Clicar abre o editor de itens.
- Abas do detalhe: **Histórico**, Notas, Atividades e Documentos (o cartão
  abre em Notas). No histórico, as linhas de **nota, atividade e documento**
  que ainda existem são links: a nota abre na aba Notas destacada, a atividade
  no formulário e o documento na prévia do GED.
- A aba **Histórico** mostra toda alteração do cartão, com quem fez, quando
  e o valor antigo → novo: campos (valor, contato, organização,
  responsável, datas, motivo da perda…), etapa, ganho/perdido/reaberto,
  produtos (adicionados, alterados, removidos), tags, campos
  personalizados, notas, anexos e atividades (criada, concluída, remarcada,
  excluída). Gravações do mesmo usuário em até 2 segundos aparecem como um
  só evento (ex.: salvar produtos recalcula o valor).

## 11. Pendências

Respondidas: P1 (cartão "Etapa" no funil Projeto), P2 (proposta aceita),
P3 (Administrador, Gestor, Vendedor), P4 (tags por entidade).

- **P5 — Tipo do funil:** adotado que **não pode ser alterado** depois de
  criado (muda os campos dos cartões). Reabrir se necessário.

## Barra de rolagem do quadro sempre visível (0.2.81)

- O quadro (modo Kanban) tem a altura da janela: vai do topo dele até o
  rodapé da tela e se ajusta ao redimensionar.
- Cada etapa rola os próprios cartões por dentro; o cabeçalho da etapa
  (nome, quantidade, valor) fica fixo.
- Por isso a **barra de rolagem lateral** (para ver as etapas da direita) fica
  sempre à vista no rodapé do quadro, mais grossa e com mais contraste que a
  barra padrão. Arrastar cartões entre etapas continua igual.
