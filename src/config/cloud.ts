import { env } from './env';

export type CloudBrowser = 'chrome' | 'firefox' | 'webkit';

/** Builds the CDP websocket endpoint for the selected cloud provider. */
export function cloudWsEndpoint(browser: CloudBrowser): string {
  const { provider, user, key, build } = env.cloud;
  if (!user || !key) {
    throw new Error('CLOUD_USERNAME and CLOUD_ACCESS_KEY must be set for cloud runs');
  }

  if (provider === 'browserstack') {
    const caps = {
      browser: { chrome: 'chrome', firefox: 'playwright-firefox', webkit: 'playwright-webkit' }[browser],
      browser_version: 'latest',
      os: browser === 'webkit' ? 'osx' : 'Windows',
      os_version: browser === 'webkit' ? 'Ventura' : '11',
      name: `PW ${env.name} ${browser}`,
      build: `pw-${env.name}-${build}`,
      'browserstack.username': user,
      'browserstack.accessKey': key,
      'browserstack.console': 'errors',
      'browserstack.networkLogs': 'true',
      'client.playwrightVersion': '1.latest',
    };
    return `wss://cdp.browserstack.com/playwright?caps=${encodeURIComponent(JSON.stringify(caps))}`;
  }

  if (provider === 'lambdatest') {
    const caps = {
      browserName: { chrome: 'Chrome', firefox: 'pw-firefox', webkit: 'pw-webkit' }[browser],
      browserVersion: 'latest',
      'LT:Options': {
        platform: browser === 'webkit' ? 'MacOS Ventura' : 'Windows 11',
        build: `pw-${env.name}-${build}`,
        name: `PW ${env.name} ${browser}`,
        user,
        accessKey: key,
        network: true,
        video: true,
        console: true,
      },
    };
    return `wss://cdp.lambdatest.com/playwright?capabilities=${encodeURIComponent(JSON.stringify(caps))}`;
  }

  throw new Error(`Unsupported CLOUD_PROVIDER: ${provider}`);
}
