import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.scriptor.estudio',
  appName: 'Scriptor',
  // Build do núcleo web (apps/web/dist), gerado por `npm run build:web`.
  webDir: '../web/dist',
  plugins: {
    // Login nativo do Google (backup/sincronização no Drive do usuário).
    // Só o provedor Google entra no APK; os demais ficam de fora.
    SocialLogin: {
      providers: {
        google: true,
        facebook: false,
        apple: false,
        twitter: false,
      },
    },
  },
};

export default config;
