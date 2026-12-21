# Google Drive — ativação do backup, da sincronização e da importação

O Scriptor já traz o código completo de backup, sincronização e
importação com o Google Drive de cada usuário (módulo
`packages/core/src/drive.ts`). Na interface:

- **Biblioteca (página inicial) → menu ⋯ → Importar do Google Drive**:
  lista os livros da pasta **Scriptor** do Drive e importa o escolhido
  ou todos, sem sobrescrever livro existente sem perguntar.
- **Biblioteca → ícone de usuário (Configurações) → Conta e Google
  Drive**: conta conectada (foto, nome, e-mail, última sincronização
  em forma curta e **Sair** no cabeçalho), **Sincronizar agora** como
  ação principal e, agrupadas, **Baixar todos** (só baixa, sem
  enviar), **Enviar todos** (só envia, sem baixar) e **Escolher do
  Drive** (importação seletiva). Os interruptores de sincronização
  automática e de salvar backup ao sincronizar ficam no mesmo cartão.
  No computador, passar o mouse sobre uma opção mostra a explicação
  detalhada no painel à direita.
  Com conta conectada não há botão Conectar: ele só aparece quando
  nenhuma conta está conectada, e Sincronizar/Baixar/Enviar renovam a
  sessão se o token tiver vencido.
- **Ferramentas → Versões e backup**: **Sincronizar agora** e **Sair**. A sincronização acontece ao conectar
  e, depois, só de forma manual — salvo se a sincronização automática for
  ligada em **Configurações** (desligada por padrão). Ao sincronizar,
  baixar ou enviar, um aviso confirma a conclusão com o horário. Nas
  transferências em uma só direção, nada é sobrescrito em silêncio: se
  o outro lado tem alterações ainda não sincronizadas, o aplicativo
  pergunta antes, como na sincronização. Excluir um livro pergunta se a cópia do
  Drive também deve ser excluída; se for mantida, o livro não volta sozinho
  à biblioteca — só por importação manual.

Para funcionar, a instalação precisa de um **client ID OAuth** de um
projeto gratuito no Google Cloud. Sem ele, o aplicativo funciona
normalmente offline e as telas mostram a sincronização como
indisponível nesta instalação. Nenhum client ID fica fixo no
código-fonte.

## Como funciona para o usuário final

- Cada pessoa conecta a **própria conta Google** e autoriza a permissão
  mínima `drive.file`: o Scriptor só enxerga os arquivos que ele mesmo
  criou no Drive dela, nada além disso. Também pede `openid profile
  email`, só para mostrar foto, nome e e-mail da conta conectada nas
  Configurações (escopos não sensíveis; quem já tinha conectado pode
  precisar confirmar o consentimento uma vez ao reconectar).
- Os backups ficam na pasta **Scriptor** do Drive, um arquivo JSON
  versionado por livro (mesmo formato do backup manual, com capa), com
  nome estável `scriptor-<id-do-livro>.json`.
- Livros que só existem no Drive entram na biblioteca pela importação
  ou pela sincronização.
- Se o mesmo livro foi alterado no aparelho e no Drive, nada é
  sobrescrito em silêncio: o aplicativo pergunta se mantém a versão do
  aparelho, a do Drive ou as duas.
- Nenhum dado passa por servidor do Scriptor: o aparelho conversa
  direto com o Google, e os livros ficam no Drive de cada usuário.

## Como o login funciona em cada plataforma

| Plataforma | Login | O que precisa estar configurado |
| --- | --- | --- |
| Site/PWA (navegador) | Google Identity Services no navegador | Client ID **Web** + origens autorizadas |
| Android (APK) | Login nativo (Credential Manager) pelo plugin `@capgo/capacitor-social-login` | Client ID **Web** (o mesmo) + client ID **Android** registrado no console (pacote + SHA-1) |
| Desktop (Windows/Linux/macOS) | Navegador do sistema + retorno local (loopback) | Client ID **Web** + URI de redirecionamento local cadastrada (passo 3) |

O Google bloqueia login dentro de WebView embutida, por isso o Android
usa o login nativo do sistema. No desktop acontecia o mesmo: a janela
do Tauri tem origem `tauri://localhost`, que não é uma origem
autorizada do cliente OAuth Web, e o Google devolvia "acesso não
autorizado" (Windows, macOS e Linux, pois os três usam WebView
embutida). Desde a 0.6.4 o desktop abre a tela do Google no
**navegador padrão do sistema** e recebe o token de volta num endereço
local, `http://127.0.0.1:47821/oauth2callback` — o fluxo de retorno
local que o Google recomenda para aplicativos de computador. Esse
endereço precisa estar cadastrado uma única vez no cliente OAuth Web
(passo 3); sem o cadastro, o Google mostra
`redirect_uri_mismatch` no navegador e o aplicativo avisa o que
cadastrar. Site/PWA e Android não são afetados por esse problema.

## Sessão lembrada (login persistente)

Depois de conectar uma vez, o aplicativo lembra a conta neste aparelho:
ao reabrir, a conexão é restaurada sem tela de login. O token de acesso
do Google dura cerca de 1 hora e fica guardado só no armazenamento
local do aplicativo; vencido, ele é renovado em silêncio (site/PWA:
Google Identity Services sem tela; Android: sessão já autorizada no
aparelho). No desktop, token vencido pede tocar em **Conectar** de
novo: abre o navegador do sistema, onde a sessão do Google costuma
continuar ativa, e o retorno é imediato. Só quando a renovação silenciosa não é possível — por
exemplo, acesso revogado ou troca de conta no navegador — a pessoa
precisa tocar em **Conectar** de novo nas Configurações, onde a conta
aparece como lembrada. **Desconectar** apaga o token guardado e esquece
a conta neste aparelho. Nenhuma senha é guardada, e sem um servidor
próprio o Google não emite token de renovação permanente para este
fluxo — por isso a renovação silenciosa é o máximo de persistência
possível em cada plataforma. Com o aplicativo aberto, a renovação
silenciosa é tentada pouco antes de o token vencer, e o login no
computador já indica a conta conhecida para o Google pular a escolha
de conta. Se a pessoa fechar a aba/janela do login ou tocar em
**Cancelar espera**, o Scriptor destrava na hora, avisa que nada foi
alterado e continua utilizável — a espera pelo login tem limite de
2 minutos. Restaurar a sessão não sincroniza
sozinho: a sincronização continua ao conectar manualmente, pelo botão
**Sincronizar** ou pela sincronização automática opcional.

## Passo a passo para o dono do projeto (uma única vez)

### 1. Criar o projeto e ativar a API

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/) e
   crie um projeto gratuito (por exemplo, **Scriptor**).
2. Em **APIs e serviços → Biblioteca**, procure **Google Drive API** e
   clique em **Ativar**.

### 2. Tela de consentimento

Em **APIs e serviços → Tela de consentimento OAuth** (em contas novas:
**Google Auth Platform → Branding/Público-alvo**):

- Tipo de usuário: **Externo**.
- Nome do aplicativo: **Scriptor**.
- E-mail de suporte e de contato: o seu.
- Escopos: adicione
  `https://www.googleapis.com/auth/drive.file` e os de identidade
  `openid`, `profile` e `email` (foto/nome/e-mail nas Configurações).
- Enquanto o app estiver em modo de **teste**, adicione os e-mails das
  pessoas que vão testar em **Usuários de teste** — só elas conseguem
  conectar. Para abrir ao público, envie o app para verificação do
  Google (costumam pedir a tela de consentimento completa, a política
  de privacidade publicada e um vídeo de demonstração). O escopo
  `drive.file` é o mínimo e não dá acesso ao restante do Drive.

### 3. Client ID Web (site, Android e desktop)

Em **APIs e serviços → Credenciais → Criar credenciais → ID do cliente
OAuth**:

- Tipo: **Aplicativo da Web**.
- **Origens JavaScript autorizadas**:
  - `https://felippedouglas.github.io` (site no GitHub Pages)
  - `http://localhost:5173` (desenvolvimento)
  - a origem de qualquer outro domínio onde o site for hospedado
- **URIs de redirecionamento autorizados** (necessário para o login no
  desktop, Windows/macOS/Linux): adicione exatamente
  `http://127.0.0.1:47821/oauth2callback`. É um endereço local do
  próprio computador de quem usa: o navegador volta para o aplicativo
  depois do login, sem passar por servidor nenhum. Sem esse cadastro,
  o login no desktop falha com `redirect_uri_mismatch` (site/PWA e
  Android continuam funcionando).
- Copie o **client ID** gerado (termina em
  `.apps.googleusercontent.com`). É esse valor que vai para a variável
  `VITE_GOOGLE_CLIENT_ID` (passo 5) — inclusive no Android, onde ele é
  o `webClientId` do login nativo. **Não** use o client ID Android no
  lugar dele.

### 4. Client ID Android (só para o APK)

Ainda em **Credenciais → Criar credenciais → ID do cliente OAuth**:

- Tipo: **Android**.
- Nome do pacote: `app.scriptor.estudio` (exatamente assim).
- **SHA-1** da chave que assina o APK instalado. Crie um client ID
  Android para cada chave usada:
  - **Debug** (builds locais): rode na pasta do projeto Android
    `cd apps/mobile/android && ./gradlew signingReport` e copie o
    SHA-1 da variante `debug`.
  - **Release das releases do GitHub**: o APK publicado é assinado com
    a chave de debug gerada na automação. Para obter o SHA-1 dela,
    baixe o `Scriptor-0.8.2-android.apk` da release e rode
    `keytool -printcert -jarfile Scriptor-0.8.2-android.apk` (requer Java
    instalado), ou abra o APK no Android Studio. Atenção: se a chave
    de debug da automação mudar, o SHA-1 muda e precisa ser
    registrado de novo. Para distribuição séria, o ideal é assinar as
    releases com uma chave própria e registrar o SHA-1 dela.
  - **Google Play** (se um dia publicar na loja): o SHA-1 de
    **App signing key certificate** em Play Console → Integridade do
    app.
- Esse client ID Android **não** é colado em nenhum arquivo do
  projeto: ele só precisa existir no console, ligando pacote + SHA-1
  ao mesmo projeto do client ID Web. Os dois precisam estar no
  **mesmo projeto** do Google Cloud.
- Mudanças no console podem levar de minutos a algumas horas para
  valer. Erro de "console do desenvolvedor não configurado
  corretamente" quase sempre é pacote/SHA-1/client ID Web divergente.

### 5. Onde colar o client ID Web

O código lê o client ID da variável de build `VITE_GOOGLE_CLIENT_ID`:

- **GitHub Pages e releases (automação):** no repositório, em
  **Settings → Secrets and variables → Actions → Variables**, crie a
  variável `VITE_GOOGLE_CLIENT_ID` com o client ID Web. O workflow já
  repassa essa variável para os builds (site, desktop e Android).
- **Desenvolvimento local:** crie o arquivo `apps/web/.env.local` com:

  ```env
  VITE_GOOGLE_CLIENT_ID=SEU_CLIENT_ID.apps.googleusercontent.com
  ```

Depois disso, gere uma nova versão (push na `main` ou release): os
botões **Conectar Google Drive**, **Sincronizar agora** e **Importar do
Google Drive** passam a funcionar para os usuários (no Android, desde
que o passo 4 também esteja feito).

## Observações

- O client ID Web não é segredo, mas só funciona nas origens
  autorizadas e, no Android, nos APKs com pacote + SHA-1 registrados.
- Sem a configuração acima, nenhuma tela promete sincronização: a
  interface mostra o estado neutro e o backup local em JSON continua
  ativo em todas as plataformas.
