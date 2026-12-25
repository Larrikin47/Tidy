import { test, expect } from '@playwright/test';
import {
  TEST_PASSWORD,
  addItemThroughUi,
  apiSignUp,
  createListThroughUi,
  doneRegion,
  escapeRegExp,
  logInThroughUi,
  logOutThroughUi,
  sidebar,
  sidebarListLink,
  toDoRegion,
  uniqueEmail,
} from './helpers';

async function uniqueSignUp(prefix: string) {
  return apiSignUp(uniqueEmail(prefix));
}

// These tests run against the live app: either a deployed Vercel URL
// (E2E_BASE_URL) or the local preview server started by playwright.config.ts.
// They talk to a real Supabase project, so VITE_SUPABASE_URL and
// VITE_SUPABASE_ANON_KEY must be present in .env.local or the environment.

test('a first-time visitor signs up, creates a list, ticks an item, and keeps it across refresh and a second browser', async ({
  page,
  browser,
}) => {
  const email = uniqueEmail('core');

  // Signed-out visitors are sent to login and never see private UI.
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
  await expect(sidebar(page)).toHaveCount(0);

  // First-time visitor opens the sign-up form and learns what is required.
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create your Tidy account' })).toBeVisible();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Enter your email address.')).toBeVisible();
  await expect(page.getByText('Choose a password.')).toBeVisible();
  await expect(page.getByText('Re-enter your password.')).toBeVisible();
  await expect(page.getByLabel('Email')).toBeFocused();

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByLabel('Confirm password', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 8 characters.')).toBeVisible();

  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByLabel('Confirm password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(sidebar(page).getByRole('heading', { name: 'Your lists' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('No lists yet')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How Tidy works' })).toBeVisible();
  await expect(sidebar(page)).toContainText(email);

  // Create the first list.
  const listName = 'Weekend plans';
  const listId = await createListThroughUi(page, listName);
  expect(listId).toMatch(/^[0-9a-f-]{36}$/);
  const listUrl = page.url();
  await expect(page.getByRole('heading', { name: 'Nothing on this list yet' })).toBeVisible();

  const listLink = sidebarListLink(page, listName);
  await expect(listLink).toBeVisible();
  await expect(listLink.locator('.list-count')).toHaveText('0 open');
  await expect(page.locator('.list-meta')).toContainText('0 open');
  await expect(page.locator('.list-meta')).toContainText('0 done');

  // Empty item text is explained inline.
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText('Enter an item first.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Add an item' })).toBeFocused();

  await addItemThroughUi(page, 'Book the car');
  await addItemThroughUi(page, 'Call bank');
  await expect(toDoRegion(page).locator('.item-text')).toHaveText(['Book the car', 'Call bank']);
  await expect(listLink.locator('.list-count')).toHaveText('2 open');

  // Tick the first item: it becomes distinct and moves below the open one.
  await toDoRegion(page)
    .getByRole('checkbox', { name: 'Mark “Book the car” as done' })
    .click();
  await expect(doneRegion(page).locator('.item-text')).toHaveText(['Book the car']);
  await expect(toDoRegion(page).locator('.item-text')).toHaveText(['Call bank']);
  await expect(doneRegion(page).locator('.item-row.is-done')).toHaveCount(1);
  const doneCheckbox = doneRegion(page).getByRole('checkbox', {
    name: 'Mark “Book the car” as not done',
  });
  await expect(doneCheckbox).toBeChecked();
  await expect(listLink.locator('.list-count')).toHaveText('1 open');
  await expect(page.locator('.list-meta')).toContainText('1 open');
  await expect(page.locator('.list-meta')).toContainText('1 done');

  // Refresh: the session and server-stored data survive.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: listName })).toBeVisible();
  await expect(toDoRegion(page).locator('.item-text')).toHaveText(['Call bank']);
  await expect(doneRegion(page).locator('.item-text')).toHaveText(['Book the car']);
  await expect(doneCheckbox).toBeChecked();
  await expect(sidebarListLink(page, listName).locator('.list-count')).toHaveText('1 open');

  // A second, signed-out browser sees nothing until the same account logs in.
  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  await secondPage.goto(listUrl);
  await expect(secondPage).toHaveURL(/\/login$/);
  await expect(secondPage.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
  await expect(secondPage.getByText(listName, { exact: true })).toHaveCount(0);
  await expect(secondPage.getByText('Book the car', { exact: true })).toHaveCount(0);

  await secondPage.getByLabel('Email').fill(email);
  await secondPage.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await secondPage.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(secondPage.getByRole('heading', { level: 1, name: listName })).toBeVisible();
  await expect(
    secondPage.getByRole('region', { name: 'Done' }).locator('.item-text'),
  ).toHaveText(['Book the car']);
  await expect(
    secondPage.getByRole('region', { name: 'To do' }).locator('.item-text'),
  ).toHaveText(['Call bank']);
  await secondContext.close();

  // Logging out clears the session; protected URLs redirect again.
  await logOutThroughUi(page);
  await expect(sidebar(page)).toHaveCount(0);
  await page.goto(listUrl);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
  await expect(page.getByText(listName, { exact: true })).toHaveCount(0);
});

test('wrong credentials, invalid input, and duplicate signups show clear errors; signed-in users skip auth pages', async ({
  page,
}) => {
  const account = await uniqueSignUp('auth');

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();

  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText('Enter your email address.')).toBeVisible();
  await expect(page.getByText('Enter your password.')).toBeVisible();

  await page.getByLabel('Email').fill('not-an-email');
  await page.getByLabel('Password', { exact: true }).fill('whatever-123');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();
  await expect(page.getByLabel('Email')).toBeFocused();

  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill('definitely-wrong');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(
    page.getByText('Incorrect email or password. Please try again.'),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('definitely-wrong');

  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(sidebar(page).getByRole('heading', { name: 'Your lists' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(sidebar(page)).toContainText(account.email);

  // Signed-in visitors are sent straight into the app.
  await page.goto('/login');
  await expect(page).toHaveURL(/\/$/);
  await expect(sidebar(page).getByRole('heading', { name: 'Your lists' })).toBeVisible();
  await page.goto('/signup');
  await expect(page).toHaveURL(/\/$/);
  await expect(sidebar(page).getByRole('heading', { name: 'Your lists' })).toBeVisible();

  await logOutThroughUi(page);

  // Signing up again with the same email explains the problem and links to login.
  await page.goto('/signup');
  await expect(page.getByRole('heading', { name: 'Create your Tidy account' })).toBeVisible();
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByLabel('Confirm password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText(
    'An account with this email already exists. Try logging in instead.',
  );
  await expect(page).toHaveURL(/\/signup$/);
  await alert.getByRole('link', { name: 'Log in instead' }).click();
  await expect(page.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue(account.email);
});

test('lists and items survive their full lifecycle, with counts and ordering persisted across reloads', async ({
  page,
}) => {
  const account = await uniqueSignUp('lifecycle');
  await logInThroughUi(page, account.email, account.password);
  await expect(page.getByText('No lists yet')).toBeVisible();

  // Creating a list requires a name.
  await page.getByLabel('New list').fill('   ');
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByText('Enter a name for your list.')).toBeVisible();
  await expect(page.getByLabel('New list')).toBeFocused();

  const listName = 'Errands';
  await page.getByLabel('New list').fill(listName);
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByRole('heading', { level: 1, name: listName })).toBeVisible();
  const listId = new URL(page.url()).pathname.split('/').pop() ?? '';
  expect(listId).toMatch(/^[0-9a-f-]{36}$/);
  const listUrl = page.url();
  const listLink = sidebarListLink(page, listName);
  await expect(page.getByRole('heading', { name: 'Nothing on this list yet' })).toBeVisible();
  await expect(listLink.locator('.list-count')).toHaveText('0 open');

  // Add items (empty input is caught inline).
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText('Enter an item first.')).toBeVisible();
  await addItemThroughUi(page, 'Buy milk');
  await addItemThroughUi(page, 'Call bank');
  await addItemThroughUi(page, 'Post letter');
  await expect(toDoRegion(page).locator('.item-text')).toHaveText([
    'Buy milk',
    'Call bank',
    'Post letter',
  ]);
  await expect(listLink.locator('.list-count')).toHaveText('3 open');

  // Tick the middle item: done items move below open items, in creation order.
  await toDoRegion(page).getByRole('checkbox', { name: 'Mark “Call bank” as done' }).click();
  await expect(toDoRegion(page).locator('.item-text')).toHaveText(['Buy milk', 'Post letter']);
  await expect(doneRegion(page).locator('.item-text')).toHaveText(['Call bank']);
  await expect(
    doneRegion(page).getByRole('checkbox', { name: 'Mark “Call bank” as not done' }),
  ).toBeChecked();
  await expect(listLink.locator('.list-count')).toHaveText('2 open');
  await expect(page.locator('.list-meta')).toContainText('2 open');
  await expect(page.locator('.list-meta')).toContainText('1 done');

  // Undo restores it to its original spot among open items.
  await doneRegion(page).getByRole('checkbox', { name: 'Mark “Call bank” as not done' }).click();
  await expect(doneRegion(page)).toHaveCount(0);
  await expect(toDoRegion(page).locator('.item-text')).toHaveText([
    'Buy milk',
    'Call bank',
    'Post letter',
  ]);
  await expect(listLink.locator('.list-count')).toHaveText('3 open');

  // Tick it again for the persistence checks below.
  await toDoRegion(page).getByRole('checkbox', { name: 'Mark “Call bank” as done' }).click();
  await expect(doneRegion(page).locator('.item-text')).toHaveText(['Call bank']);

  // Edit: required text, Escape cancels, Save persists.
  await toDoRegion(page).getByRole('button', { name: 'Edit item: Buy milk' }).click();
  await page.getByLabel('Edit item text').fill('');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Enter an item first.')).toBeVisible();
  await expect(page.getByLabel('Edit item text')).toBeFocused();

  await page.getByLabel('Edit item text').fill('Discard this');
  await page.getByLabel('Edit item text').press('Escape');
  await expect(page.getByLabel('Edit item text')).toHaveCount(0);
  await expect(toDoRegion(page).getByText('Buy milk', { exact: true })).toBeVisible();

  await toDoRegion(page).getByRole('button', { name: 'Edit item: Buy milk' }).click();
  await page.getByLabel('Edit item text').fill('Buy oat milk');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(toDoRegion(page).locator('.item-text')).toHaveText([
    'Buy oat milk',
    'Post letter',
  ]);

  // Rename: required name, then save.
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByLabel('List name')).toBeFocused();
  await page.getByLabel('List name').fill('');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Enter a name for your list.')).toBeVisible();

  const newName = 'Weekend errands';
  await page.getByLabel('List name').fill(newName);
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { level: 1, name: newName })).toBeVisible();
  await expect(sidebarListLink(page, newName).locator('.list-count')).toHaveText('2 open');
  await expect(sidebarListLink(page, listName)).toHaveCount(0);
  await expect(page).toHaveURL(listUrl);

  // Reload: rename, edits, done state and ordering all come back from the server.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: newName })).toBeVisible();
  await expect(toDoRegion(page).locator('.item-text')).toHaveText([
    'Buy oat milk',
    'Post letter',
  ]);
  await expect(doneRegion(page).locator('.item-text')).toHaveText(['Call bank']);
  await expect(
    doneRegion(page).getByRole('checkbox', { name: 'Mark “Call bank” as not done' }),
  ).toBeChecked();
  await expect(sidebarListLink(page, newName).locator('.list-count')).toHaveText('2 open');
  await expect(page.locator('.list-meta')).toContainText('2 open');
  await expect(page.locator('.list-meta')).toContainText('1 done');

  // Delete an item.
  await toDoRegion(page).getByRole('button', { name: 'Delete item: Post letter' }).click();
  await expect(toDoRegion(page).locator('.item-text')).toHaveText(['Buy oat milk']);
  await expect(sidebarListLink(page, newName).locator('.list-count')).toHaveText('1 open');

  // Delete the list: Cancel keeps it, confirming removes it and returns home.
  const deleteButton = page.getByRole('button', { name: 'Delete', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Delete this list?' });

  await deleteButton.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(`“${newName}” and its 2 items`);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: newName })).toBeVisible();
  await expect(page).toHaveURL(listUrl);

  await deleteButton.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete list' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole('heading', { name: 'A clear head starts with a short list.' }),
  ).toBeVisible();
  await expect(page.getByText('No lists yet')).toBeVisible();
  await expect(
    sidebar(page).getByRole('link', { name: new RegExp(escapeRegExp(newName)) }),
  ).toHaveCount(0);

  // The deletion is persisted too.
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'A clear head starts with a short list.' }),
  ).toBeVisible();
  await expect(page.getByText('No lists yet')).toBeVisible();
  await expect(
    sidebar(page).getByRole('link', { name: new RegExp(escapeRegExp(newName)) }),
  ).toHaveCount(0);
});
