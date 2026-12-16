// Pictures for docs/screenshots/ and PRs, saved only with SHOTS=1 (audit MNT-4, 14 Dec 2026): an ordinary test
// run never rewrites the tracked screenshots. The test around a picture still runs either way.
//   SHOTS=1 npx playwright test e2e/app.spec.ts --project=phone
type Shootable = { screenshot(options: { path: string }): Promise<unknown> };

/** `settle`: how long to wait first for the picture's sake (a globe still turning, confetti still falling). */
export const shot = async (target: Shootable, { settle = 0, ...options }: { path: string; fullPage?: boolean; settle?: number }): Promise<void> => {
  if (!process.env.SHOTS) return;
  await new Promise((done) => setTimeout(done, settle));
  await target.screenshot(options);
};
