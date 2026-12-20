# Scriptor Mobile

Casca Capacitor do Scriptor para Android, a partir do núcleo em
`packages/core`.

- Configuração: `capacitor.config.ts` (`appId` `app.scriptor.estudio`,
  `webDir` apontando para o build de `apps/web/dist`).
- Projeto Android gerado em `android/` com `npx cap add android` e
  sincronizado com `npx cap sync android` (na raiz: `npm run cap:sync`,
  depois de `npm run build:web`).
- O APK instalável (`Scriptor-android.apk`, build de depuração assinado
  com a chave de debug) é compilado no GitHub Actions
  (`.github/workflows/release.yml`, job `android`, JDK 21) e publicado
  na release. Compilar localmente exige JDK 21 e o Android SDK
  (plataforma 37): `cd android && ./gradlew assembleDebug`.
