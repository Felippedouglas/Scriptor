import { describe, expect, it } from 'vitest';
import { APP_VERSION, checkForUpdate, compareVersions, pickAssetForPlatform } from '../src/updates';

const assets = [
  { name: 'Scriptor-0.7.0-android.apk', browser_download_url: 'https://exemplo/apk' },
  { name: 'Scriptor-0.7.0-windows-setup.exe', browser_download_url: 'https://exemplo/exe' },
  { name: 'Scriptor-0.7.0-linux.AppImage', browser_download_url: 'https://exemplo/appimage' },
  { name: 'Scriptor-0.7.0-linux.deb', browser_download_url: 'https://exemplo/deb' },
  { name: 'Scriptor-0.7.0-macos.dmg', browser_download_url: 'https://exemplo/dmg' },
  { name: 'Scriptor-0.7.0-web.zip', browser_download_url: 'https://exemplo/zip' },
];

describe('comparação de versões', () => {
  it('ordena x.y.z e ignora o v', () => {
    expect(compareVersions('0.6.0', '0.6.0')).toBe(0);
    expect(compareVersions('v0.7.0', '0.6.0')).toBeGreaterThan(0);
    expect(compareVersions('0.6.0', '0.10.0')).toBeLessThan(0);
    expect(compareVersions('1.0.0', '0.9.9')).toBeGreaterThan(0);
  });
});

describe('instalador da plataforma', () => {
  it('escolhe o arquivo certo de cada plataforma', () => {
    expect(pickAssetForPlatform(assets, 'android')).toBe('https://exemplo/apk');
    expect(pickAssetForPlatform(assets, 'windows')).toBe('https://exemplo/exe');
    expect(pickAssetForPlatform(assets, 'macos')).toBe('https://exemplo/dmg');
    expect(pickAssetForPlatform(assets, 'linux')).toBe('https://exemplo/appimage');
    expect(pickAssetForPlatform(assets, 'web')).toBeNull();
    expect(pickAssetForPlatform([], 'android')).toBeNull();
  });
});

describe('verificação de atualização', () => {
  const fakeFetch = (body: unknown, ok = true) =>
    (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

  it('avisa quando há versão mais nova, com o instalador da plataforma', async () => {
    const info = await checkForUpdate({
      currentVersion: '0.6.0',
      platform: 'android',
      fetchFn: fakeFetch({ tag_name: 'v0.7.0', html_url: 'https://exemplo/release', assets }),
    });
    expect(info).toEqual({
      version: '0.7.0',
      releaseUrl: 'https://exemplo/release',
      downloadUrl: 'https://exemplo/apk',
      platform: 'android',
    });
  });

  it('silêncio quando já está atualizado ou a rede falha', async () => {
    await expect(checkForUpdate({
      currentVersion: APP_VERSION, platform: 'web',
      fetchFn: fakeFetch({ tag_name: `v${APP_VERSION}`, assets }),
    })).resolves.toBeNull();
    await expect(checkForUpdate({
      platform: 'web', fetchFn: fakeFetch({}, false),
    })).resolves.toBeNull();
    await expect(checkForUpdate({
      platform: 'web',
      fetchFn: (async () => { throw new Error('sem rede'); }) as unknown as typeof fetch,
    })).resolves.toBeNull();
  });
});
