// A small W3C WebDriver client for safaridriver: just what the iOS Safari tests need (sessions, pages,
// scripts, elements and screenshots). No dependency: fetch against safaridriver's local port.

type Json = Record<string, unknown>;
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';

export class WebDriverError extends Error {}

const call = async (base: string, method: string, path: string, body?: Json, timeoutMs = 60_000): Promise<unknown> => {
  const response = await fetch(base + path, {
    method,
    signal: AbortSignal.timeout(timeoutMs),
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await response.json().catch(() => ({}))) as { value?: unknown };
  const value = json.value as { error?: string; message?: string } | undefined;
  if (!response.ok || (value && typeof value === 'object' && 'error' in value && value.error)) {
    throw new WebDriverError(`${method} ${path}: ${value?.error ?? response.status} ${value?.message ?? ''}`.trim());
  }
  return json.value;
};

export type Element = { id: string };

export class Session {
  private constructor(
    private readonly base: string,
    readonly id: string,
    readonly capabilities: Json,
  ) {}

  /** A Safari session in the simulator with this UDID (it must be booted). */
  static async start(driver: string, udid: string): Promise<Session> {
    const value = (await call(driver, 'POST', '/session', {
      capabilities: {
        alwaysMatch: { browserName: 'safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': udid },
      },
    }, 120_000)) as { sessionId: string; capabilities: Json };
    return new Session(`${driver}/session/${value.sessionId}`, value.sessionId, value.capabilities);
  }

  private do = (method: string, path: string, body?: Json, timeoutMs?: number) => call(this.base, method, path, body, timeoutMs);

  /** Ends the session. Not waited for long: a session that has stopped answering won't answer this either. */
  close = async (): Promise<void> => {
    await this.do('DELETE', '', undefined, 10_000).catch(() => undefined);
  };

  /** True when Safari's session is gone: the driver no longer knows it, or no longer answers. */
  ended = (): Promise<boolean> =>
    this.do('GET', '/url', undefined, 10_000).then(
      () => false,
      (error: Error) => /invalid session id/.test(error.message) || error.name === 'TimeoutError',
    );

  go = async (url: string): Promise<void> => {
    await this.do('POST', '/url', { url });
  };

  /** Loads the page again, from the server or the service worker (going to an address that differs only after
   *  its "#" doesn't). */
  reload = async (): Promise<void> => {
    await this.do('POST', '/refresh', {});
  };

  url = async (): Promise<string> => (await this.do('GET', '/url')) as string;

  /** Runs `script` (a function body) in the page; its `return` value comes back. */
  run = async <T>(script: string, ...args: unknown[]): Promise<T> => (await this.do('POST', '/execute/sync', { script, args })) as T;

  find = async (css: string): Promise<Element> => {
    const value = (await this.do('POST', '/element', { using: 'css selector', value: css })) as Record<string, string>;
    return { id: value[ELEMENT] };
  };

  /** The first element of `css` whose text contains `text`, waiting up to `timeoutMs` for it to appear. */
  findText = async (css: string, text: string, timeoutMs = 10_000): Promise<Element> => {
    const end = Date.now() + timeoutMs;
    for (;;) {
      try {
        const value = (await this.do('POST', '/element', {
          using: 'xpath',
          value: `//${css}[contains(normalize-space(.), ${JSON.stringify(text)})]`,
        })) as Record<string, string>;
        return { id: value[ELEMENT] };
      } catch (error) {
        if (Date.now() > end) throw new WebDriverError(`No ${css} with the text "${text}" (${(error as Error).message})`);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  };

  /**
   * Presses a button or link from inside the page (element.click()). safaridriver's own clicks and touch
   * actions don't work in the iOS Simulator with Xcode 27 / Safari 27: the finger goes down
   * (pointerdown, touchstart) but never lifts, so no click ever happens. Layout, rendering and the app's
   * code are still real iOS Safari; only the finger is simulated.
   */
  press = async (element: Element): Promise<void> => {
    await this.run('arguments[0].scrollIntoView({ block: "center" }); arguments[0].click();', { [ELEMENT]: element.id });
  };

  /** The screen as a PNG. */
  screenshot = async (): Promise<Buffer> => Buffer.from((await this.do('GET', '/screenshot')) as string, 'base64');

  /** Waits until `script` returns something truthy, and returns it. */
  waitFor = async <T>(what: string, script: string, timeoutMs = 10_000): Promise<T> => {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const value = await this.run<T>(script).catch(() => undefined);
      if (value) return value;
      if (Date.now() > end) throw new WebDriverError(`Timed out waiting for ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };
}
