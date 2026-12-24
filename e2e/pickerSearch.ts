// The search box of the window a name is picked in (src/ui/NamePicker.tsx). Silhouette's window keeps it behind the
// word Search on a touch screen, so the names have its room (WM, 24 Dec 2026): this taps the word first.
import { expect, Locator, Page } from '@playwright/test';

export const searchBox = async (page: Page): Promise<Locator> => {
  const dialog = page.getByRole('dialog');
  const box = dialog.getByRole('searchbox');
  const word = dialog.getByRole('button', { name: 'Search', exact: true });
  await expect(box.or(word)).toBeVisible();
  if (await word.isVisible()) await word.click();
  return box;
};
