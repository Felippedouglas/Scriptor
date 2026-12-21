# Scriptor

O Scriptor é um aplicativo para escrever livros, pensado para organizar a
história inteira em um só lugar: biblioteca de livros com capa, estrutura
de partes, capítulos e cenas, editor com formatação e modo foco, fichas
de personagens, locais e notas, linha do tempo e ferramentas de revisão,
com salvamento automático e backup de versões no próprio aparelho.
Funciona no navegador como site instalável (PWA) e em versões para
Windows, Linux, macOS e Android, sempre a partir da mesma base de código,
com interface em português e temas claro e escuro.

## Downloads

Os arquivos de cada versão ficam na página de
[Releases](https://github.com/Felippedouglas/Scriptor/releases) deste
repositório. Baixe o arquivo da plataforma desejada:

| Arquivo | Plataforma | Como instalar |
| --- | --- | --- |
| `Scriptor-0.12.3-windows-setup.exe` | Windows | Execute o instalador e siga as telas. Como o instalador ainda não tem assinatura digital, o Windows pode mostrar um aviso de editor desconhecido ("O Windows protegeu o seu PC"): clique em **Mais informações** e depois em **Executar assim mesmo**. |
| `Scriptor-0.12.3-linux.AppImage` | Linux | Dê permissão de execução ao arquivo (botão direito → Propriedades → Permitir execução, ou `chmod +x Scriptor-0.12.3-linux.AppImage`) e abra o arquivo. Não precisa instalar. |
| `Scriptor-0.12.3-linux.deb` | Linux (Debian/Ubuntu) | Abra o arquivo com o instalador de pacotes da distribuição ou rode `sudo apt install ./Scriptor-0.12.3-linux.deb`. |
| `Scriptor-0.12.3-macos.dmg` | macOS | Abra o arquivo e arraste o Scriptor para a pasta Aplicativos. Na primeira abertura, se o macOS bloquear por ser de um desenvolvedor não identificado, clique com o botão direito no aplicativo e escolha **Abrir**. |
| `Scriptor-0.12.3-android.apk` | Android | Abra o arquivo no celular e confirme a instalação. O Android pede permissão para instalar aplicativos de fora da loja: permita a instalação a partir do navegador ou do gerenciador de arquivos usado no download. |
| `Scriptor-0.12.3-web.zip` | Navegador | Versão web (PWA) para publicar em qualquer hospedagem de site estático. Para uso direto, sem baixar nada, a versão web também fica publicada no GitHub Pages deste repositório e pode ser instalada pelo navegador (menu do navegador → **Instalar aplicativo** / **Adicionar à tela inicial**), funcionando offline depois da primeira visita. |

Os livros e as configurações ficam salvos no aparelho em que o Scriptor
é usado. Para levar um livro de um aparelho para outro, use a exportação
e a importação de backup em JSON ou o backup/sincronização no Google
Drive do próprio usuário, quando ativado na instalação.

## Recursos

- Biblioteca de livros com capa (gerada ou enviada), nome e última alteração
- Gênero do livro (um ou mais, ou "Outro"): modelo de estrutura e meta
  típica ao criar, ferramentas em destaque por tipo de escrita e troca
  de categoria a qualquer momento em Ferramentas → Livro
- Estrutura de partes, capítulos e cenas, com status e reordenação
- Editor com negrito, itálico, citação, separador, alinhamento e recuo
  de parágrafos, fonte do livro escolhível, modo foco e contagem de palavras
- Fichas de personagens, locais e notas, ligadas às cenas
- Linha do tempo da história, com busca
- Buscar e substituir em todo o livro
- Marcações de revisão: selecione um trecho, marque para rever depois
  e navegue entre as marcações (destaque só na tela, fora das exportações)
- Estatísticas de escrita: palavras por dia, ritmo, sequência de dias e
  meta diária com progresso
- Sprint de escrita: sessão cronometrada com meta de palavras, acompanhada
  no editor
- Análise de texto: palavras e expressões mais repetidas e frases longas
  demais, por cena ou no livro inteiro
- Presença na história: em quais cenas cada personagem e local aparece,
  pelas fichas vinculadas e pelas menções no texto
- Leitura em voz alta da cena com a voz do aparelho, para revisar pelo
  ouvido
- Salvamento automático, versões registradas e restauração
- Backup completo em JSON (exportar e importar, incluindo a capa)
- Exportação completa: PDF, EPUB, DOCX, HTML, Markdown, TXT e backup
  JSON, gerados no próprio aparelho, com capa e formatação
- Lixeiras de livros e de itens, com restauração
- Tema claro e escuro, interface em português, uso offline

- Importação de manuscritos em TXT e Markdown
- Backup, sincronização, importação e transferência em uma só direção
  (**Baixar todos os livros** ou **Enviar todos os livros**) pelo
  Google Drive do próprio usuário, com a conexão lembrada no aparelho
  (ativação depende do client ID da instalação — ver
  [docs/GOOGLE-DRIVE.md](docs/GOOGLE-DRIVE.md))
- Atualização dentro do aplicativo: ao abrir, procura uma nova versão,
  pergunta antes de baixar, mostra o progresso do download e só abre o
  instalador depois da confirmação (no site/PWA, recarrega com a versão
  nova). A versão instalada aparece em Configurações → Sobre

Em desenvolvimento (ainda não disponíveis nesta versão):

- Importação de manuscritos em DOCX

## Privacidade

Os livros ficam no aparelho do usuário: o Scriptor não exige conta e não
envia o conteúdo dos livros para servidores. O backup em JSON é gerado e
guardado pelo próprio usuário. Detalhes em
[docs/PRIVACIDADE.md](docs/PRIVACIDADE.md).

## Desenvolvimento

O código-fonte fica neste repositório, em uma base única TypeScript/React:

- `packages/core` — núcleo compartilhado (biblioteca, estrutura, editor,
  fichas, ferramentas, dados locais, backup e exportações)
- `apps/web` — site/PWA
- `apps/desktop` — casca Tauri para Windows, Linux e macOS
- `apps/mobile` — casca Capacitor para Android

Arquitetura e decisões em [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

Requer Node.js 24 ou mais recente. Na raiz do repositório:

```sh
npm install     # instala as dependências dos workspaces
npm run dev     # sobe o site/PWA em modo de desenvolvimento (Vite)
npm test        # testes automatizados do núcleo (Vitest)
npm run build   # build de produção do site em apps/web/dist
```

As releases são geradas automaticamente pelo GitHub Actions
(`.github/workflows/release.yml`): a cada atualização na branch `main`
que toque no aplicativo, a release `v0.12.3` é criada/atualizada com o
ZIP da versão web, os instaladores de Windows, Linux e macOS (Tauri) e
o APK de Android (Capacitor). A versão web também é publicada no
GitHub Pages pelo workflow `.github/workflows/pages.yml`.

Estado atual: núcleo web/PWA funcional, com dados salvos localmente no
aparelho, e cascas desktop (Tauri) e Android (Capacitor) preparadas para
gerar os instaladores nas releases. O backup/sincronização via Google Drive está implementado no código
(ativação pelo client ID, ver docs/GOOGLE-DRIVE.md); exportação completa
(PDF, EPUB, DOCX, HTML, Markdown, TXT e JSON) disponível; importação
DOCX é a próxima etapa.

## Licença

Todos os direitos reservados, até a definição de uma licença pública.
O código pode ser lido neste repositório; o uso do aplicativo segue os
termos apresentados nele.
