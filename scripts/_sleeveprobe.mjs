// 살펴보기용: 소매 굵기(__bc.vmArmSize)를 잰다. 사용: node scripts/_sleeveprobe.mjs [html 경로]
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIST, launch, clickStart } from './lib.mjs';
const html = process.argv[2] ? path.resolve(process.argv[2]) : DIST;
const L = await launch({ width: 640, height: 360 });
const page = await L.context.newPage();
await page.goto(pathToFileURL(html).href + '?test=1&clock=manual&seed=11&view=0');
await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
await clickStart(page);
await page.evaluate(() => window.__bc.step(30));
console.log(JSON.stringify(await page.evaluate(() => window.__bc.vmArmSize && window.__bc.vmArmSize())));
await L.browser.close();
