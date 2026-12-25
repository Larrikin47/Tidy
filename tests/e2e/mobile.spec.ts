import { test, expect } from '@playwright/test';
import {
  TEST_PASSWORD,
  addItemThroughUi,
  doneRegion,
  noHorizontalOverflow,
  sidebar,
  sidebarListLink,
  toDoRegion,
  uniqueEmail,
} from './helpers';

// Runs in the `mobile-chromium` project (Pixel 7 viewport, touch enabled).

test('a phone user can sign up, create a list, tick an item, and move between the list and the index', async ({
  page,
}) => {
  const email = uniqueEmail('mobile');

  await page.goto('/signup');
  await expect(page.getByRole('heading', { name: 'Create your Tidy account' })).toBeVisible();
  await noHorizontalOverflow(page);

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByLabel('Confirm password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(sidebar(page).getByRole('heading', { name: 'Your lists' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('No lists yet')).toBeVisible();
  await noHorizontalOverflow(page);

  // Create a list from the sidebar; on phones the new list fills the screen.
  await page.getByLabel('New list').fill('Groceries');
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Groceries' })).toBeVisible();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  await expect(sidebar(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Nothing on this list yet' })).toBeVisible();
  await noHorizontalOverflow(page);

  await addItemThroughUi(page, 'Milk');
  await addItemThroughUi(page, 'Bread');
  await expect(toDoRegion(page).locator('.item-text')).toHaveText(['Milk', 'Bread']);
  await expect(page.locator('.list-meta')).toContainText('2 open');

  await toDoRegion(page).getByRole('checkbox', { name: 'Mark “Milk” as done' }).click();
  await expect(doneRegion(page).locator('.item-text')).toHaveText(['Milk']);
  await expect(toDoRegion(page).locator('.item-text')).toHaveText(['Bread']);
  await expect(
    doneRegion(page).getByRole('checkbox', { name: 'Mark “Milk” as not done' }),
  ).toBeChecked();
  await noHorizontalOverflow(page);

  // The back link returns to the list index pane (the sidebar is the index on phones).
  await page.getByRole('link', { name: 'All lists' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(sidebar(page)).toBeVisible();
  await expect(sidebar(page).getByRole('heading', { name: 'Your lists' })).toBeVisible();

  const listLink = sidebarListLink(page, 'Groceries');
  await expect(listLink).toBeVisible();
  await expect(listLink.locator('.list-count')).toHaveText('1 open');
  await expect(sidebar(page)).toContainText(email);
  await noHorizontalOverflow(page);

  // Re-open the list and refresh: the session and data persist on a phone too.
  await listLink.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Groceries' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Groceries' })).toBeVisible();
  await expect(toDoRegion(page).locator('.item-text')).toHaveText(['Bread']);
  await expect(doneRegion(page).locator('.item-text')).toHaveText(['Milk']);
  await expect(
    doneRegion(page).getByRole('checkbox', { name: 'Mark “Milk” as not done' }),
  ).toBeChecked();
  await expect(sidebar(page)).toBeHidden();
  await noHorizontalOverflow(page);
});
