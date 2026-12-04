// Starts a built app once with a fresh profile and checks that it works: the window loads and the start-up
// self-check finds yt-dlp and ffmpeg running. Exits 1 with the reason otherwise (used by the Mac workflow).
// Usage: node scripts/smoke-test.js <path to the app's executable>
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'media-saver-'));
const app = spawn(process.argv[2], ['--remote-debugging-port=9333', `--user-data-dir=${profile}`], { stdio: 'inherit' });
app.on('exit', () => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  let page;
  for (let i = 0; i < 120 && !page; i++) {
    await sleep(500);
    page = await fetch('http://127.0.0.1:9333/json')
      .then((r) => r.json())
      .then((targets) => targets.find((t) => t.type === 'page'))
      .catch(() => null);
  }
  if (!page) throw new Error('The app window did not open within 60 s.');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  const reply = new Promise((resolve) => (ws.onmessage = (m) => resolve(JSON.parse(m.data))));
  const expression = `(async () => {
    for (let i = 0; i < 60 && !document.getElementById('about-version')?.textContent; i++) await new Promise((r) => setTimeout(r, 500));
    return { version: document.getElementById('about-version')?.textContent, engine: await window.api.engineVersion(), problems: await window.api.selfCheck() };
  })()`;
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  const result = (await reply).result?.result?.value;
  console.log(JSON.stringify(result, null, 2));
  if (!result?.version) throw new Error('The page did not load.');
  if (result.problems.length) throw new Error(result.problems.join('\n'));
}

main()
  .then(() => console.log('Smoke test passed.'))
  .catch((e) => {
    console.error(`Smoke test failed: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => app.kill());
