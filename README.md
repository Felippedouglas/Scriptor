# Scriptor — Estúdio de Escrita

Aplicativo para escrever livros, com estrutura, editor, fichas, linha do
tempo, backup automático e exportação.

## Downloads

As versões para Windows, Linux, macOS e Android ficam na página de
**Releases** deste repositório. A versão web funciona direto no navegador
e pode ser instalada como aplicativo. No iOS, a distribuição é feita pela
App Store.

## Recursos

- Biblioteca de livros com capa, estrutura de partes, capítulos e cenas
- Editor com formatação, recuo e alinhamento de parágrafos, modo foco
- Fichas de personagens, locais e notas, ligadas às cenas
- Linha do tempo da história
- Backup automático com versões e restauração
- Backup e sincronização no Google Drive do próprio usuário
- Exportação em PDF, EPUB, DOCX, HTML, Markdown e TXT
- Importação de manuscritos em DOCX, TXT e Markdown
- Tema claro e escuro, interface em português

## Privacidade

Os livros ficam no aparelho do usuário. O backup no Google Drive é
opcional e usa a conta do próprio usuário, com acesso apenas aos arquivos
criados pelo Scriptor. Detalhes em [docs/PRIVACIDADE.md](docs/PRIVACIDADE.md).

## Desenvolvimento

O código-fonte fica neste repositório, em uma base única TypeScript/React:
`packages/core` (núcleo compartilhado), `apps/web` (site/PWA),
`apps/desktop` (Tauri — Windows, Linux e macOS) e `apps/mobile`
(Capacitor — Android e iOS). Arquitetura e decisões em
[docs/ARQUITETURA.md](docs/ARQUITETURA.md).

Requer Node.js 20 ou mais recente. Na raiz do repositório:

```sh
npm install     # instala as dependências dos workspaces
npm run dev     # sobe o site/PWA em modo de desenvolvimento (Vite)
npm test        # testes automatizados do núcleo (Vitest)
npm run build   # build de produção do site em apps/web/dist
```

Estado atual: núcleo web/PWA funcional (biblioteca, estrutura, editor,
fichas, linha do tempo, ferramentas, versões, backup JSON, exportação
TXT/Markdown, temas e uso offline), com dados salvos localmente no
navegador. Google Drive, cascas nativas (Tauri/Capacitor) e exportação
PDF/EPUB/DOCX são as próximas etapas, com pontos de extensão anotados
no código.

## Licença

Todos os direitos reservados, até a definição de uma licença pública.
O código pode ser lido neste repositório; o uso do aplicativo segue os
termos apresentados nele.
