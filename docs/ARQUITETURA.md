# Scriptor para usuários externos — plano de portabilidade

Data: 19/12/2026
Objetivo: transformar o Scriptor em plataforma independente
para usuários externos, com backup/sincronização no Google Drive
de cada usuário, código em repositório no GitHub, documentação e releases
baixáveis para site, Android, Windows, Linux e macOS.

## Decisão de tecnologia (recomendada)

Uma base de código só, em TypeScript, reaproveitando a lógica e a interface
atuais (que já são web):

- **Núcleo compartilhado (TypeScript + React):** biblioteca, estrutura,
  editor, fichas, linha do tempo, ferramentas, exportações
  (PDF, EPUB, DOCX, HTML, Markdown, TXT, JSON) e importações.
- **Site:** o mesmo núcleo publicado como site/PWA (instalável, funciona
  offline depois da primeira visita).
- **Windows, Linux e macOS:** Tauri (casca nativa leve sobre o núcleo web),
  gerando instaladores .msi/.exe, .AppImage/.deb e .dmg.
- **Android:** Capacitor (casca nativa sobre o núcleo web), gerando
  .apk instalável direto (e .aab, se um dia for para a Google Play).
- **Dados locais:** banco local no aparelho (SQLite nas cascas nativas,
  IndexedDB no site), salvamento automático igual ao atual. O app funciona
  100% offline; o Drive é backup/sincronização, não requisito.

Alternativa considerada: Flutter (Dart) também cobre essas plataformas,
mas exigiria reescrever editor rico e exportações DOCX/EPUB/PDF do zero.
TypeScript reaproveita o que já existe e foi aprovado.

## Backup e sincronização via Google Drive (de cada usuário)

- Cada usuário conecta a própria conta Google (OAuth 2.0) dentro do app.
- Permissão mínima: `drive.file` — o Scriptor só enxerga os arquivos que
  ele mesmo criou no Drive do usuário, nada além disso.
- Estrutura no Drive do usuário: pasta "Scriptor" com um arquivo de backup
  por livro (JSON versionado, mesmo formato do backup atual, incluindo capa).
- Acesso na interface: importação de livros do Drive direto da
  biblioteca (menu ⋯ da página inicial) e bloco completo em
  Ferramentas → Versões e backup (conectar, sincronizar, automático,
  desconectar), com o mesmo estado de conexão.
- Login: Google Identity Services na web/PWA; no Android, login nativo
  (Credential Manager) via `@capgo/capacitor-social-login`, porque o
  Google bloqueia login em WebView embutida. Os dois caminhos devolvem
  access token com escopo `drive.file` para a mesma API REST.
- Sincronização: envio automático após salvar (com atraso curto), botão
  "Sincronizar agora", verificação ao abrir o app. Se o Drive tiver versão
  mais nova, oferece restaurar; se os dois lados mudaram desde a última
  sincronização, mantém as duas versões e pede decisão — nunca sobrescreve
  em silêncio.
- Requer um projeto no Google Cloud (gratuito) em nome do Scriptor, com
  clientes OAuth para web, Android e desktop. Para sair do modo de
  teste e atender qualquer usuário, o Google pede verificação do app
  (tela de consentimento, política de privacidade, vídeo de demonstração).

## Repositório no GitHub e releases

- Repositório único (monorepo): núcleo, cascas nativas, documentação.
- Documentação: README (o que é, capturas, downloads), guia do usuário,
  guia de desenvolvimento (como rodar e compilar), política de privacidade,
  licença e registro de mudanças (CHANGELOG).
- Releases automáticas via GitHub Actions
  (`.github/workflows/release.yml`): a cada atualização na branch `main`
  que toque no aplicativo (e também manualmente, via workflow_dispatch),
  compila e cria/atualiza a release `v0.8.2` com o ZIP da versão web,
  os instaladores de Windows (NSIS), Linux (AppImage e .deb) e macOS
  (.dmg) via Tauri, e o APK de Android via Capacitor. O usuário final
  baixa direto da release, sem compilar nada.
- A versão web também é publicada no GitHub Pages
  (`.github/workflows/pages.yml`, base `/Scriptor/`), instalável pelo
  navegador como PWA.
- O APK da release é o build de depuração (assembleDebug), assinado com
  a chave de debug: instalável direto, fora da loja. Publicar na Google
  Play exige conta única (US$ 25) e chave de assinatura própria — pode
  ficar para depois.
- Demora das releases (diagnóstico 0.8.1/0.8.2): não é o aplicativo.
  O job de publicação (`publish`) depende do job `desktop` inteiro,
  cuja matriz inclui `macos-latest`; os runners macOS do GitHub são
  escassos e o job fica na fila ou falha com "job was not acquired by
  Runner", o que pula a publicação e exige reexecução manual — mesmo
  com web, Windows, Linux e Android já prontos. Correção proposta
  para aplicar no workflow no próximo lançamento (autorização do
  Felipe): separar o macOS da matriz `desktop` em job próprio
  (`desktop-macos`) e tirar o macOS das dependências do `publish`,
  que passa a publicar com web + Windows + Linux + Android assim que
  ficarem prontos; um job final `attach-macos` (needs: publish +
  desktop-macos, `if: always()`) anexa o `.dmg` à mesma release
  quando o runner macOS concluir. Assim a release sai no tempo das
  plataformas rápidas e o macOS entra depois, sem reexecução manual.
  Alternativa mais simples, se preferir release sempre completa:
  manter a dependência, mas com `timeout-minutes` no job macOS e
  reexecução automática dos jobs falhos. O binário universal
  (Intel + Apple Silicon) também dobra o tempo de compilação do
  macOS; manter é decisão de compatibilidade, não de velocidade.
- Assinatura de código: sem certificado, Windows e macOS mostram aviso de
  "editor desconhecido" na primeira instalação. Certificados são pagos e
  podem entrar depois; as primeiras releases podem sair sem assinatura,
  com o aviso explicado na documentação.

## Atualização no computador

- O instalador da atualização é baixado para o cache do aplicativo
  (não para a pasta Downloads) e limpo ao abrir o aplicativo. Isso
  vale da 0.6.6 em diante: um instalador baixado por uma versão
  anterior pode ter ficado em Downloads e não é apagado pelo
  aplicativo — pode ser excluído manualmente.
- Na primeira abertura de uma versão nova, a casca desktop limpa o
  cache do WebView (cache HTTP e service worker da versão anterior)
  pelo lado nativo, antes de a janela ser criada, para o aplicativo
  atualizado nunca abrir em tela vazia com a página antiga. Os livros
  ficam no armazenamento local do WebView e não são tocados.

## Ordem de execução

1. Criar o repositório e a estrutura do projeto (monorepo, núcleo web).
2. Portar o núcleo: biblioteca, estrutura, editor, fichas, ferramentas,
   linha do tempo, lixeiras, temas e menus — mesmo visual aprovado.
3. Dados locais + importação do backup JSON atual.
4. Exportações e importações de manuscrito.
5. Google Drive: login, backup, sincronização e conflitos.
6. Cascas nativas: desktop (Tauri) e Android (Capacitor).
7. CI de releases no GitHub Actions + documentação completa.
8. Testes em cada plataforma e release pública (v0.8.2).

## O que depende de decisão do Felipe

- Nome e visibilidade do repositório (público ou privado) e licença
  (código aberto ou apenas releases públicas).
- Conta Google Cloud para o projeto OAuth do Drive (gratuita).
- Contas de loja e certificados de assinatura, quando for publicar
  nas lojas (podem ficar para depois das primeiras releases).
