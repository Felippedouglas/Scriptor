# Google Drive — ativação do backup e da sincronização

O Scriptor já traz o código de backup/sincronização com o Google Drive de
cada usuário (módulo `packages/core/src/drive.ts`, interface em
**Ferramentas → Versões e backup**). Para funcionar, a instalação precisa
de um **client ID OAuth** de um projeto gratuito no Google Cloud. Sem ele,
o aplicativo funciona normalmente offline e a tela de backup mostra a
sincronização como indisponível nesta instalação.

## Como funciona para o usuário final

- Cada pessoa conecta a **própria conta Google** e autoriza a permissão
  mínima `drive.file`: o Scriptor só enxerga os arquivos que ele mesmo
  criou no Drive dela, nada além disso.
- Os backups ficam na pasta **Scriptor** do Drive, um arquivo JSON
  versionado por livro (mesmo formato do backup manual, com capa), com
  nome estável `scriptor-<id-do-livro>.json`.
- Sincronização manual em **Sincronizar agora** e automática opcional
  após salvar. Livros que só existem no Drive entram na biblioteca.
- Se o mesmo livro foi alterado no aparelho e no Drive, nada é
  sobrescrito em silêncio: o aplicativo pergunta se mantém a versão do
  aparelho, a do Drive ou as duas.

## Passo a passo para o dono do projeto (uma única vez)

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/) e
   crie um projeto gratuito (por exemplo, **Scriptor**).
2. Em **APIs e serviços → Biblioteca**, ative a **Google Drive API**.
3. Em **APIs e serviços → Tela de consentimento OAuth**:
   - Tipo de usuário: **Externo**.
   - Nome do aplicativo: **Scriptor — Estúdio de Escrita**.
   - E-mail de suporte e de contato: o seu.
   - Escopos: adicione apenas
     `https://www.googleapis.com/auth/drive.file`.
   - Enquanto o app estiver em modo de teste, adicione os e-mails das
     pessoas que vão testar em **Usuários de teste**. Para abrir ao
     público, envie o app para verificação do Google (a tela de
     consentimento, a política de privacidade publicada e um vídeo de
     demonstração costumam ser pedidos).
4. Em **APIs e serviços → Credenciais → Criar credenciais → ID do cliente
   OAuth**:
   - Tipo: **Aplicativo da Web**.
   - **Origens JavaScript autorizadas**:
     - `https://felippedouglas.github.io` (site no GitHub Pages)
     - `http://localhost:5173` (desenvolvimento)
     - Adicione também a origem de qualquer outro domínio onde o site
       for hospedado.
   - Não é necessário URI de redirecionamento (o fluxo é por token no
     navegador).
5. Copie o **client ID** gerado (termina em
   `.apps.googleusercontent.com`).

## Onde colar o client ID

O código lê o client ID da variável de build `VITE_GOOGLE_CLIENT_ID`
(nunca fica fixo no código-fonte):

- **GitHub Pages / releases (automação):** no repositório, em
  **Settings → Secrets and variables → Actions → Variables**, crie a
  variável `VITE_GOOGLE_CLIENT_ID` com o client ID. O workflow já repassa
  essa variável para o build.
- **Desenvolvimento local:** crie o arquivo `apps/web/.env.local` com:

  ```env
  VITE_GOOGLE_CLIENT_ID=SEU_CLIENT_ID.apps.googleusercontent.com
  ```

Depois disso, basta gerar uma nova versão (push na `main` ou release):
o botão **Conectar Google Drive** passa a funcionar para os usuários.

## Observações

- O client ID de aplicativo web não é segredo, mas só funciona nas
  origens autorizadas acima.
- Nenhum dado passa por servidor do Scriptor: o navegador conversa
  direto com o Google, e os livros ficam no Drive de cada usuário.
- Nas cascas desktop/Android, o fluxo de login no navegador embutido
  ainda precisa de validação própria; a sincronização está garantida na
  versão web/PWA.
