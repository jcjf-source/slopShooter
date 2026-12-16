import { chromium } from 'playwright';
import { once } from 'node:events';
import { server } from '../server.mjs';

// A fresh origin, profile and port for each suite. Never reads player saves.
export async function withBrowser(run) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
    const origin = 'http://127.0.0.1:' + server.address().port;
    await run(browser, origin);
  } finally {
    await browser?.close();
    server.close();
  }
}
