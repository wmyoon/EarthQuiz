// Pictures for docs/screenshots/ and PRs, saved only with SHOTS=1 (audit MNT-4, 14 Dec 2026): an ordinary test
// run never rewrites the tracked screenshots. The test around a picture still runs either way.
//   SHOTS=1 npx playwright test e2e/app.spec.ts --project=phone
type Shootable = { screenshot(options: { path: string }): Promise<unknown> };

export const shot = async (target: Shootable, options: { path: string; fullPage?: boolean }): Promise<void> => {
  if (process.env.SHOTS) await target.screenshot(options);
};
