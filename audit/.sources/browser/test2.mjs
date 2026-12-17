import { chromium } from 'playwright';
const args = process.env.CHROME_ARGS ? process.env.CHROME_ARGS.split(' ') : ['--no-sandbox','--disable-dev-shm-usage'];
console.log('args', args);
const browser = await chromium.launch({ headless: true, args, timeout: 30000 });
browser.on('disconnected', () => console.log('DISCONNECTED'));
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
page.on('crash', () => console.log('PAGE CRASH'));
page.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0,200)));
page.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0,300)));
try {
  await page.goto('data:text/html,<h1>Hello</h1><canvas id=c width=100 height=100></canvas><script>const x=c.getContext("2d");x.fillStyle="red";x.fillRect(0,0,50,50);document.title="ok"</script>', { timeout: 15000 });
  console.log('TITLE', await page.title());
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'audit/.sources/test2.png' });
  console.log('shot ok');
} catch (e) { console.log('ERR', String(e).slice(0,800)); }
await browser.close();
