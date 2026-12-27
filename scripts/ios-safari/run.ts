// Runs the app in real Safari on iOS simulators, driven by safaridriver (Safari's own WebDriver), on a Mac
// with Xcode. Builds the app with the beta off, serves it, and runs tests.ts on each
// simulator upright, with a screenshot per test in test-results/ios-safari/.
//
//   npm run test:ios                           the default devices (devices.ts)
//   npm run test:ios -- --device "iPad (A16)"  one device (repeat for more)
//   npm run test:ios -- --no-build             use the dist/ already built
//
// The simulators can't be turned sideways from the command line, so the sideways checks stay in
// e2e/tablet.spec.ts (Playwright) and the manual simulator checks.
import { execFileSync, spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { boot, DEFAULT_DEVICES, findDevice, iosVersion, reopenSafari, shutdown } from './devices.ts';
import { TESTS } from './tests.ts';
import { Session } from './webdriver.ts';

const APP_PORT = 4480;
const DRIVER_PORT = 4481;
const BASE = `http://127.0.0.1:${APP_PORT}`;
const DRIVER = `http://127.0.0.1:${DRIVER_PORT}`;
const OUT = path.resolve('test-results/ios-safari');
/** How many times one test may start Safari again after its session ended. */
const RESTARTS = 3;

const args = process.argv.slice(2);
const devices = args.flatMap((arg, i) => (arg === '--device' && args[i + 1] ? [args[i + 1]] : []));
const build = !args.includes('--no-build');

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const waitForUrl = async (url: string, what: string, timeoutMs = 30_000): Promise<void> => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await sleep(300);
  }
  throw new Error(`${what} didn't start (${url})`);
};

const children: ChildProcess[] = [];
const start = (command: string, commandArgs: string[], env?: NodeJS.ProcessEnv): ChildProcess => {
  const child = spawn(command, commandArgs, { stdio: 'ignore', env: { ...process.env, ...env } });
  children.push(child);
  return child;
};

/** The app server. The offline test stops it, so to Safari the site is unreachable, as with no connection. */
let appServer: ChildProcess | null = null;
const startApp = async (): Promise<void> => {
  appServer = start('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(APP_PORT), '--strictPort']);
  await waitForUrl(BASE, 'The app server');
};
const stopApp = async (): Promise<void> => {
  appServer?.kill();
  appServer = null;
  const end = Date.now() + 15_000;
  while (Date.now() < end && (await fetch(BASE).then(() => true, () => false))) await sleep(300);
};
const server = { stop: stopApp, start: startApp };
const stopAll = (): void => {
  for (const child of children) child.kill();
};
process.on('exit', stopAll);
process.on('SIGINT', () => process.exit(130));

/** "Safari 27.3", from `safaridriver --version` ("Included with Safari 27.3 (…)"). */
const safariVersion = (): string => {
  try {
    return /Safari [\d.]+/.exec(execFileSync('safaridriver', ['--version'], { encoding: 'utf8' }))?.[0] ?? 'This safaridriver';
  } catch {
    return 'This safaridriver';
  }
};

const main = async (): Promise<number> => {
  if (process.platform !== 'darwin') throw new Error('The iOS Safari tests need a Mac with Xcode.');
  execFileSync('xcrun', ['simctl', 'help'], { stdio: 'ignore' });

  if (build) {
    console.log('Building the app (beta off, as on the live site)…');
    execFileSync('npm', ['run', 'build'], { stdio: 'inherit', env: { ...process.env, VITE_BETA: 'off' } });
  }
  await startApp();
  start('safaridriver', ['-p', String(DRIVER_PORT)]);
  await waitForUrl(`${DRIVER}/status`, 'safaridriver');

  fs.rmSync(OUT, { recursive: true, force: true });
  let failures = 0;
  for (const name of devices.length ? devices : DEFAULT_DEVICES) {
    const device = findDevice(name);
    if (!device) {
      console.log(`\n${name}: not installed, skipped. Add it in Xcode (Window → Devices and Simulators) or with\n  xcrun simctl create "${name}" <device type> <iOS runtime>`);
      continue;
    }
    console.log(`\n${name} (iOS ${iosVersion(device)})`);
    const booted = boot(device);
    // Shuts down a simulator this run booted (one already open is left as it was).
    const done = (): void => {
      if (booted) shutdown(device);
    };
    const open = (): Promise<Session | null> =>
      Session.start(DRIVER, device.udid).catch((error: Error) => {
        // safaridriver 27 drops the connection on iOS 17 simulators, and 27.3 can't drive iOS 18 (below): use iOS 26.
        console.log(`  FAIL couldn't start Safari: ${error.message}`);
        return null;
      });
    let session = await open();
    if (!session) {
      failures += 1;
      done();
      continue;
    }
    // safaridriver 27.3 (macOS 27.3) starts a session on an iOS 18 simulator and lists its window, then answers every
    // command with "no such window" without asking Safari (26 Dec 2026; iOS 18.4 and 18.6, however many simulators
    // are running; iOS 26.2 works). Say so once instead of failing every test with it.
    const noWindow = await session.url().then(() => false, (error: Error) => /no such window/.test(error.message));
    if (noWindow) {
      console.log(
        `  FAIL safaridriver can't reach Safari's window on iOS ${iosVersion(device)}: every command answers "no such window".\n` +
          `       ${safariVersion()} does this on iOS 18 simulators; it drives iOS 26. Run on a simulator with iOS 26\n` +
          `       (the newest iOS a device name is installed on is the one used), or with an earlier or later safaridriver.`,
      );
      failures += 1;
      await session.close();
      done();
      continue;
    }
    const isTablet = String(session.capabilities['safari:deviceType']) === 'iPad';
    const dir = path.join(OUT, slug(name));
    fs.mkdirSync(dir, { recursive: true });
    try {
      tests: for (const [index, test] of TESTS.entries()) {
        for (let restarts = 0; ; ) {
          const started = Date.now();
          try {
            // Each test starts from nothing stored.
            await session.go(`${BASE}/`);
            await session.run('localStorage.clear(); sessionStorage.clear();');
            const note = await test.run({ session, base: BASE, isTablet, server });
            const notes = [note, restarts ? `Safari started again ${restarts}×` : ''].filter(Boolean).join('; ');
            console.log(`  PASS ${test.name}${notes ? ` (${notes})` : ''} ${Date.now() - started} ms`);
            break;
          } catch (error) {
            if (!appServer) await startApp(); // a test that stopped it and failed before starting it again
            // Safari's session ended: on the iOS 26.2 simulator a new page process now and then dies as it loads
            // (a bus error in the simulator's loader, before any of the app runs). The session then goes with it,
            // or stops answering. A wait that timed out hides either, so ask. Open Safari again and run the test
            // again, RESTARTS times at most; the count is in the report.
            const ended = await session.ended();
            if (ended && restarts < RESTARTS) {
              await session.close();
              reopenSafari(device);
              const next = await open();
              if (next) {
                session = next;
                restarts += 1;
                continue;
              }
            }
            failures += 1;
            console.log(`  FAIL ${test.name}\n       ${(error as Error).message}`);
            // Still ended: the rest of this device's tests can't run, but the other devices still can.
            if (ended) {
              const left = TESTS.length - index - 1;
              failures += left;
              if (left) console.log(`  SKIP the other ${left} test(s): Safari's session ended`);
              break tests;
            }
            break;
          }
        }
        fs.writeFileSync(path.join(dir, `${index + 1}-${slug(test.name)}.png`), await session.screenshot().catch(() => Buffer.alloc(0)));
      }
    } finally {
      await session.close();
      done();
    }
  }
  console.log(failures ? `\n${failures} failed. Screenshots: ${OUT}` : `\nAll passed. Screenshots: ${OUT}`);
  return failures ? 1 : 0;
};

main().then(
  (code) => process.exit(code),
  (error: Error) => {
    console.error(error.message);
    process.exit(1);
  },
);
