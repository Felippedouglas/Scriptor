import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.scriptor.estudio',
  appName: 'Scriptor',
  // Build do núcleo web (apps/web/dist), gerado por `npm run build:web`.
  webDir: '../web/dist',
};

export default config;
