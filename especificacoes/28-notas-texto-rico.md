# 28 — Notas com texto rico, PDF e resumo de reunião rico (0.2.181)

## Editor (todas as notas: cartão, contato, organização e observações do To Do)
- TipTap (`src/dashboard/ui/RichEditor.tsx`). Barra de ferramentas:
  - negrito, itálico, sublinhado, tachado e marca-texto;
  - título e subtítulo, listas com marcadores e numeradas, citação/destaque, alinhamento e linha divisória;
  - link, imagem (colar, arrastar ou escolher), vídeo do YouTube (outros vídeos entram como link "Vídeo: …") e tabela (+/− linha e coluna);
  - limpar formatação, desfazer e refazer.
- Imagens vão para o GED ao salvar (tipo "Foto/imagem"). A nota guarda só a referência (`<img data-doc-id>`); ao abrir, o arquivo é carregado do GED. Clicar na imagem abre o documento.
- Arquivos que não são imagem (colados, arrastados ou "Anexar arquivo") continuam como anexo da nota.
- Ditado por voz e transcrição de reunião entram no ponto do cursor (ou no fim).
- Transcrição de reunião: antes de escolher o arquivo, uma janela pergunta o **contexto da reunião** (vendas, negociação, acompanhamento de cliente, implantação, suporte, reclamação, cancelamento, cobrança, reunião interna ou outro, com detalhes opcionais). A IA usa o contexto para dar o foco do resumo, e ele aparece no topo da nota. A última escolha fica lembrada.

## Formato (`src/lib/richNote.ts`)
- Nota rica = `<!--rich-->` + HTML. Notas antigas (texto simples com `[imagem:<doc>]`) continuam aparecendo como antes e viram texto rico na primeira edição (`plainToHtml`).
- `noteText`/`noteBodyText` transformam o HTML em texto para o histórico, a busca, o Copiloto e o "Copiar". O "Copiar" leva também o HTML, para colar formatado.
- Limpeza com DOMPurify (`src/lib/richSanitize.ts`) ao mostrar e ao salvar:
  - sem scripts nem eventos;
  - imagens só do GED, `blob:` ou `data:image`;
  - `iframe` só do YouTube ou Vimeo;
  - links abrem em nova aba.

## PDF da nota (`src/lib/notePdf.ts`)
- Botão "Exportar a nota em PDF" ao lado de copiar, editar, fixar e excluir.
- PDF A4 com pdf-lib e Helvetica (texto selecionável):
  - cabeçalho com o nome do registro, data e autor;
  - títulos, parágrafos, negrito/itálico/sublinhado, marca-texto, links, listas (inclusive aninhadas), citação, tabela (o cabeçalho não fica sozinho no fim da página) e linha;
  - imagens: PNG/JPEG direto; SVG, WebP e GIF passam por canvas. Vídeos viram o link;
  - rodapé "página N de M".
- Caracteres que a fonte padrão não tem (ex.: emoji) somem; setas viram "->".

## Resumo de reunião rico (`summaryHtml` em `src/lib/meetingSummary.ts`)
- A IA devolve também o clima (positivo/neutro/tenso/negativo) e o motivo, as decisões, e itens no formato "Rótulo: detalhe".
- A nota sai com:
  - título; participantes e arquivo; resumo em destaque;
  - clima;
  - **Panorama da reunião** (gráfico de barras com a quantidade de itens por seção e a régua do clima, em SVG);
  - decisões, pontos relevantes, pontos de atenção (marcados) e demandas;
  - **Próximos passos** em tabela (#, ação, responsável, prazo) e no **Fluxo dos próximos passos** (caixas numeradas com setas, em SVG);
  - devolutivas, reclamações (marcadas) e sugestões;
  - próxima reunião em destaque.
- Seções vazias não aparecem.
