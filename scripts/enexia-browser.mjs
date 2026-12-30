import assert from 'node:assert/strict';

// Run against each real shell in its existing disposable Playwright scenario.
export async function checkSwitcher(page, current) {
  const before = page.url();
  const trigger = page.getByRole('button', { name: 'Enexia apps', exact: true });
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: 'Enexia apps' });
  await drawer.waitFor();
  assert.equal(await drawer.locator('.enx-heading .enx-symbol').count(), 1);
  assert.equal(await drawer.locator('.enx-mark').count(), 2);
  const close = drawer.getByRole('button', { name: 'Close Enexia apps', exact: true });
  assert.ok(await close.evaluate(el => el.offsetHeight >= (matchMedia('(max-width:600px)').matches ? 44 : 38)));
  assert.equal(await drawer.locator('[aria-current="true"] strong').textContent(), current);
  assert.equal(await drawer.getByRole('link').count(), 0);
  assert.equal(await drawer.locator('.enx-row').count(), 2);
  assert.ok(await drawer.evaluate(node => node.scrollWidth <= node.clientWidth));
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'hidden' });
  assert.equal(await trigger.evaluate(node => document.activeElement === node), true);
  assert.equal(page.url(), before);
}
