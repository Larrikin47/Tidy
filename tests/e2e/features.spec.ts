import { test, expect } from '@playwright/test';
import {
  addItemThroughUi,
  apiCreateItem,
  apiCreateList,
  apiGetRow,
  apiSignUp,
  createListThroughUi,
  doneRegion,
  filterButton,
  hasSupabaseEnv,
  isoDateOffset,
  isDenied,
  itemRow,
  logInThroughUi,
  restRequest,
  restRpc,
  returnedRows,
  shortDateOffset,
  sidebar,
  sidebarListLink,
  toDoRegion,
  uniqueEmail,
  wasBlocked,
} from './helpers';

// Feature coverage against a real Supabase project: rich list features,
// sharing/collaboration and the security boundary around shared lists.

test.describe('list features', () => {
  test.skip(
    !hasSupabaseEnv(),
    'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (in .env.local or the environment).',
  );

  test('due dates, filters, drag-free reordering and clear-completed persist across reloads', async ({
    page,
  }) => {
    const account = await apiSignUp(uniqueEmail('features'));
    await logInThroughUi(page, account.email, account.password);
    await createListThroughUi(page, 'Weekend');
    const listId = new URL(page.url()).pathname.split('/').pop() ?? '';

    const today = isoDateOffset(0);
    const tomorrow = isoDateOffset(1);
    const yesterday = isoDateOffset(-1);

    await addItemThroughUi(page, 'Pay rent', today);
    await addItemThroughUi(page, 'Call bank', tomorrow);
    await addItemThroughUi(page, 'Post letter', yesterday);
    await addItemThroughUi(page, 'Buy milk');

    await expect(toDoRegion(page).locator('.item-text')).toHaveText([
      'Pay rent',
      'Call bank',
      'Post letter',
      'Buy milk',
    ]);

    // Due-date chips describe each date relative to today in local time.
    await expect(itemRow(page, 'Pay rent').locator('.due-chip')).toHaveText('Due today');
    await expect(itemRow(page, 'Pay rent').locator('.due-chip')).toHaveClass(
      /due-chip-today/,
    );
    await expect(itemRow(page, 'Call bank').locator('.due-chip')).toHaveText(
      'Due tomorrow',
    );
    await expect(itemRow(page, 'Call bank').locator('.due-chip')).toHaveClass(
      /due-chip-soon/,
    );
    await expect(itemRow(page, 'Post letter').locator('.due-chip')).toHaveText(
      `Overdue · ${shortDateOffset(-1)}`,
    );
    await expect(itemRow(page, 'Post letter').locator('.due-chip')).toHaveClass(
      /due-chip-overdue/,
    );
    await expect(itemRow(page, 'Buy milk').locator('.due-chip')).toHaveCount(0);

    // Tick Pay rent: it moves to Done and its chip becomes quiet (never overdue).
    await toDoRegion(page)
      .getByRole('checkbox', { name: 'Mark “Pay rent” as done' })
      .click();
    await expect(doneRegion(page).locator('.item-text')).toHaveText(['Pay rent']);
    await expect(itemRow(page, 'Pay rent').locator('.due-chip')).toHaveText(
      shortDateOffset(0),
    );
    await expect(itemRow(page, 'Pay rent').locator('.due-chip')).toHaveClass(
      /due-chip-done/,
    );
    await expect(itemRow(page, 'Pay rent').locator('.due-chip')).not.toContainText(
      'Due today',
    );

    // Filters show the right slice and expose counts + pressed state.
    const group = page.getByRole('group', { name: 'Filter items' });
    await expect(group.getByRole('button', { name: /^All/ })).toContainText('4');
    await expect(group.getByRole('button', { name: /^To do/ })).toContainText('3');
    await expect(group.getByRole('button', { name: /^Done/ })).toContainText('1');
    await expect(filterButton(page, 'All')).toHaveAttribute('aria-pressed', 'true');

    await filterButton(page, 'To do').click();
    await expect(filterButton(page, 'To do')).toHaveAttribute('aria-pressed', 'true');
    await expect(toDoRegion(page).locator('.item-text')).toHaveText([
      'Call bank',
      'Post letter',
      'Buy milk',
    ]);
    await expect(doneRegion(page)).toHaveCount(0);

    await filterButton(page, 'Done').click();
    await expect(toDoRegion(page)).toHaveCount(0);
    await expect(doneRegion(page).locator('.item-text')).toHaveText(['Pay rent']);

    await filterButton(page, 'All').click();
    await expect(toDoRegion(page).locator('.item-text')).toHaveCount(3);
    await expect(doneRegion(page).locator('.item-text')).toHaveText(['Pay rent']);

    // Reorder open items with the accessible buttons (works on touch too).
    await page.getByRole('button', { name: 'Move “Buy milk” up' }).click();
    await expect(page.getByText('Buy milk moved to position 2 of 3.')).toBeAttached();
    await expect(toDoRegion(page).locator('.item-text')).toHaveText([
      'Call bank',
      'Buy milk',
      'Post letter',
    ]);

    await page.getByRole('button', { name: 'Move “Buy milk” up' }).click();
    await expect(page.getByText('Buy milk moved to position 1 of 3.')).toBeAttached();
    await expect(toDoRegion(page).locator('.item-text')).toHaveText([
      'Buy milk',
      'Call bank',
      'Post letter',
    ]);

    // Reload: manual order, done state and due-date chips all come from the server.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Weekend' })).toBeVisible();
    await expect(toDoRegion(page).locator('.item-text')).toHaveText([
      'Buy milk',
      'Call bank',
      'Post letter',
    ]);
    await expect(doneRegion(page).locator('.item-text')).toHaveText(['Pay rent']);
    await expect(itemRow(page, 'Post letter').locator('.due-chip')).toHaveText(
      `Overdue · ${shortDateOffset(-1)}`,
    );

    // Edit Buy milk's due date through the item edit form.
    await page.getByRole('button', { name: 'Edit item: Buy milk' }).click();
    await page.getByLabel('Edit due date').fill(today);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(itemRow(page, 'Buy milk').locator('.due-chip')).toHaveText('Due today');

    await page.reload();
    await expect(itemRow(page, 'Buy milk').locator('.due-chip')).toHaveText('Due today');

    // Clear completed asks first; Cancel keeps the item.
    await page.getByRole('button', { name: 'Clear completed' }).click();
    const dialog = page.getByRole('dialog', { name: 'Clear completed items?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('1 completed item');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(doneRegion(page).locator('.item-text')).toHaveText(['Pay rent']);

    await page.getByRole('button', { name: 'Clear completed' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Clear completed' }).click();
    await expect(page.getByText('Cleared 1 completed item.')).toBeVisible();
    await expect(doneRegion(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Clear completed' })).toHaveCount(0);

    // The Done filter now explains its empty state, with a way back to everything.
    await filterButton(page, 'Done').click();
    await expect(page.getByRole('heading', { name: 'Nothing done yet' })).toBeVisible();
    await page.getByRole('button', { name: 'Show all items' }).click();
    await expect(toDoRegion(page).locator('.item-text')).toHaveText([
      'Buy milk',
      'Call bank',
      'Post letter',
    ]);

    // Server state matches what the UI shows.
    const stored = await restRequest(
      `items?select=text,done,due_date,position&list_id=eq.${listId}&order=position.asc`,
      { token: account.accessToken },
    );
    expect(stored.status).toBe(200);
    expect(returnedRows(stored)).toEqual([
      expect.objectContaining({ text: 'Buy milk', done: false, due_date: today, position: 1000 }),
      expect.objectContaining({ text: 'Call bank', done: false, due_date: tomorrow, position: 2000 }),
      expect.objectContaining({ text: 'Post letter', done: false, due_date: yesterday, position: 3000 }),
    ]);
  });

  test('share dialog and collaborator permissions with live RLS enforcement', async ({
    page,
    browser,
  }) => {
    const owner = await apiSignUp(uniqueEmail('owner'));
    const member = await apiSignUp(uniqueEmail('member'));
    const outsider = await apiSignUp(uniqueEmail('outsider'));
    const list = await apiCreateList(owner, 'Shared weekend');
    await apiCreateItem(owner, list.id, 'Owner item');

    const baseURL =
      (test.info().project.use.baseURL as string | undefined) ?? 'http://127.0.0.1:4173';

    // --- Owner invites a collaborator through the sharing dialog ------------
    await logInThroughUi(page, owner.email, owner.password);
    await sidebarListLink(page, 'Shared weekend').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Shared weekend' })).toBeVisible();

    await page.getByRole('button', { name: 'Share list' }).click();
    const dialog = page.getByRole('dialog', { name: /^Share “Shared weekend”$/ });
    await expect(dialog).toBeVisible();
    const emailInput = dialog.getByLabel('Invite by email');
    const shareSubmit = dialog.getByRole('button', { name: 'Share list' });

    await shareSubmit.click();
    await expect(dialog.getByRole('alert')).toHaveText('Enter your email address.');
    await emailInput.fill('not-an-email');
    await shareSubmit.click();
    await expect(dialog.getByRole('alert')).toHaveText('Enter a valid email address.');

    await emailInput.fill(`tidy-nobody-${Date.now()}@example.com`);
    await shareSubmit.click();
    await expect(dialog.getByRole('alert')).toHaveText(
      'No Tidy account uses that email. Ask them to create an account first.',
    );

    await emailInput.fill(owner.email);
    await shareSubmit.click();
    await expect(dialog.getByRole('alert')).toHaveText('You already own this list.');

    await emailInput.fill(`  ${member.email.toUpperCase()}  `);
    await shareSubmit.click();
    await expect(dialog.getByText(`Shared with ${member.email}. They can now open this list.`)).toBeVisible();
    await expect(emailInput).toHaveValue('');
    await expect(dialog.getByRole('button', { name: `Remove access for ${member.email}` })).toBeVisible();

    await emailInput.fill(member.email);
    await shareSubmit.click();
    await expect(dialog.getByRole('alert')).toHaveText(
      'That person already has access to this list.',
    );

    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Shared with 1 person')).toBeVisible();

    // The share lives in the database.
    const storedShares = await restRequest(
      `list_shares?select=list_id,user_id,email&list_id=eq.${list.id}`,
      { token: owner.accessToken },
    );
    expect(storedShares.status).toBe(200);
    expect(returnedRows(storedShares)).toEqual([
      { list_id: list.id, user_id: member.userId, email: member.email },
    ]);

    // --- Collaborator uses the shared list ---------------------------------
    const memberContext = await browser.newContext({ baseURL });
    const memberPage = await memberContext.newPage();
    await logInThroughUi(memberPage, member.email, member.password);

    const memberLink = sidebarListLink(memberPage, 'Shared weekend');
    await expect(memberLink).toBeVisible();
    await expect(memberLink.locator('.list-shared-tag')).toHaveText('Shared with you');
    await memberLink.click();
    await expect(
      memberPage.getByRole('heading', { level: 1, name: 'Shared weekend' }),
    ).toBeVisible();
    await expect(
      memberPage.locator('#main-content').getByText('Shared with you', { exact: true }),
    ).toBeVisible();
    await expect(
      memberPage.getByText(
        'You can add, tick, edit, reorder and delete items. Only the owner can rename, delete or share this list.',
      ),
    ).toBeVisible();

    // Owner-only list controls are absent for the collaborator.
    await expect(memberPage.getByRole('button', { name: 'Share list' })).toHaveCount(0);
    await expect(memberPage.getByRole('button', { name: 'Rename' })).toHaveCount(0);
    await expect(memberPage.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);

    // Add, tick, reorder, edit and delete items.
    await addItemThroughUi(memberPage, 'Member item');
    await toDoRegion(memberPage)
      .getByRole('checkbox', { name: 'Mark “Owner item” as done' })
      .click();
    await expect(doneRegion(memberPage).locator('.item-text')).toHaveText(['Owner item']);

    await addItemThroughUi(memberPage, 'Second member item');
    await expect(toDoRegion(memberPage).locator('.item-text')).toHaveText([
      'Member item',
      'Second member item',
    ]);

    await memberPage.getByRole('button', { name: 'Move “Second member item” up' }).click();
    await expect(memberPage.getByText('Second member item moved to position 1 of 2.')).toBeAttached();
    await expect(toDoRegion(memberPage).locator('.item-text')).toHaveText([
      'Second member item',
      'Member item',
    ]);

    await memberPage.getByRole('button', { name: 'Edit item: Member item' }).click();
    await memberPage.getByLabel('Edit item text').fill('Member edited');
    await memberPage.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(
      toDoRegion(memberPage).locator('.item-text'),
    ).toHaveText(['Second member item', 'Member edited']);

    await memberPage.getByRole('button', { name: 'Delete item: Second member item' }).click();
    await expect(toDoRegion(memberPage).locator('.item-text')).toHaveText(['Member edited']);
    await expect(doneRegion(memberPage).locator('.item-text')).toHaveText(['Owner item']);

    // --- Collaborator cannot rename, delete, re-share or spoof columns ------
    const memberRename = await restRequest(`lists?id=eq.${list.id}`, {
      method: 'PATCH',
      token: member.accessToken,
      body: { name: 'Hijacked' },
      prefer: 'return=representation',
    });
    expect(wasBlocked(memberRename), `member renamed list: ${memberRename.status} ${memberRename.text}`).toBe(true);

    const memberDelete = await restRequest(`lists?id=eq.${list.id}`, {
      method: 'DELETE',
      token: member.accessToken,
      prefer: 'return=representation',
    });
    expect(wasBlocked(memberDelete), `member deleted list: ${memberDelete.status} ${memberDelete.text}`).toBe(true);

    const memberReshare = await restRpc('share_list', member, {
      target_list_id: list.id,
      invitee_email: outsider.email,
    });
    expect(memberReshare.status).toBe(200);
    expect(memberReshare.data).toBe('not_owner');

    const memberUnshare = await restRpc('unshare_list', member, {
      target_list_id: list.id,
      member_user_id: owner.userId,
    });
    expect(memberUnshare.status).toBe(200);
    expect(memberUnshare.data).toBe(false);

    const storedItems = await restRequest(
      `items?select=id,text,done,position,user_id&list_id=eq.${list.id}&order=position.asc`,
      { token: owner.accessToken },
    );
    const itemsAfterMember = returnedRows(storedItems) as Array<{
      id: string;
      text: string;
      done: boolean;
      position: number;
      user_id: string;
    }>;
    expect(itemsAfterMember.map((item) => item.text)).toEqual(['Member edited', 'Owner item']);
    expect(itemsAfterMember.map((item) => item.done)).toEqual([false, true]);
    expect(itemsAfterMember.map((item) => item.user_id)).toEqual([
      member.userId,
      owner.userId,
    ]);

    const memberMovesPosition = await restRequest(`items?id=eq.${itemsAfterMember[0].id}`, {
      method: 'PATCH',
      token: member.accessToken,
      body: { position: 1 },
      prefer: 'return=representation',
    });
    expect(isDenied(memberMovesPosition)).toBe(true);

    const memberWritesShares = await restRequest('list_shares', {
      method: 'POST',
      token: member.accessToken,
      body: { list_id: list.id, user_id: outsider.userId, email: outsider.email },
    });
    expect(isDenied(memberWritesShares)).toBe(true);

    // Members only see their own share row; the owner sees every row.
    const memberShareRows = await restRequest('list_shares?select=user_id,email,list_id', {
      token: member.accessToken,
    });
    expect(memberShareRows.status).toBe(200);
    expect(returnedRows(memberShareRows)).toEqual([
      { user_id: member.userId, email: member.email, list_id: list.id },
    ]);

    // --- Outsider is kept out at the API and in the UI -----------------------
    const outsiderListRead = await restRequest(`lists?select=id,name&id=eq.${list.id}`, {
      token: outsider.accessToken,
    });
    expect(wasBlocked(outsiderListRead)).toBe(true);
    expect(outsiderListRead.text).not.toContain('Shared weekend');

    const outsiderItemRead = await restRequest(`items?select=id,text&list_id=eq.${list.id}`, {
      token: outsider.accessToken,
    });
    expect(wasBlocked(outsiderItemRead)).toBe(true);
    expect(outsiderItemRead.text).not.toContain('Owner item');
    expect(outsiderItemRead.text).not.toContain('Member edited');

    const outsiderReorder = await restRpc('reorder_items', outsider, {
      target_list_id: list.id,
      item_ids: itemsAfterMember.map((item) => item.id),
    });
    expect(outsiderReorder.status).toBe(200);
    expect(outsiderReorder.data).toBe(false);

    const outsiderShare = await restRpc('share_list', outsider, {
      target_list_id: list.id,
      invitee_email: outsider.email,
    });
    expect(outsiderShare.data).toBe('not_owner');

    const outsiderUnshare = await restRpc('unshare_list', outsider, {
      target_list_id: list.id,
      member_user_id: member.userId,
    });
    expect(outsiderUnshare.data).toBe(false);

    const outsiderShareRows = await restRequest('list_shares?select=user_id,email', {
      token: outsider.accessToken,
    });
    expect(outsiderShareRows.status).toBe(200);
    expect(returnedRows(outsiderShareRows)).toHaveLength(0);

    const outsiderContext = await browser.newContext({ baseURL });
    const outsiderPage = await outsiderContext.newPage();
    await logInThroughUi(outsiderPage, outsider.email, outsider.password);
    await expect(outsiderPage.getByText('No lists yet')).toBeVisible();
    await outsiderPage.goto(`/lists/${list.id}`);
    await expect(
      outsiderPage.getByRole('heading', { name: 'We couldn’t find that list.' }),
    ).toBeVisible();
    await expect(outsiderPage.getByText('Shared weekend', { exact: true })).toHaveCount(0);
    await expect(outsiderPage.getByText('Owner item', { exact: true })).toHaveCount(0);
    await expect(outsiderPage.getByText('Member edited', { exact: true })).toHaveCount(0);
    await outsiderContext.close();

    // --- Owner sees the collaborator's changes and removes access -----------
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Shared weekend' })).toBeVisible();
    await expect(toDoRegion(page).locator('.item-text')).toHaveText(['Member edited']);
    await expect(doneRegion(page).locator('.item-text')).toHaveText(['Owner item']);
    await expect(page.getByText('Shared with 1 person')).toBeVisible();

    await page.getByRole('button', { name: 'Share list' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: `Remove access for ${member.email}` }).click();
    await expect(dialog.getByText(`Removed access for ${member.email}.`)).toBeVisible();
    await expect(
      dialog.getByText('Not shared with anyone yet. Only you can see this list.'),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    const ownerStillThere = await apiGetRow(owner, 'lists', list.id);
    expect(ownerStillThere).toMatchObject({ name: 'Shared weekend', user_id: owner.userId });

    // --- Access is gone for the former collaborator everywhere ---------------
    const memberListRead = await restRequest(`lists?select=id,name&id=eq.${list.id}`, {
      token: member.accessToken,
    });
    expect(wasBlocked(memberListRead)).toBe(true);

    const memberItemRead = await restRequest(`items?select=id,text&list_id=eq.${list.id}`, {
      token: member.accessToken,
    });
    expect(wasBlocked(memberItemRead)).toBe(true);
    expect(memberItemRead.text).not.toContain('Owner item');

    const memberReorderAfter = await restRpc('reorder_items', member, {
      target_list_id: list.id,
      item_ids: itemsAfterMember.map((item) => item.id),
    });
    expect(memberReorderAfter.data).toBe(false);

    await memberPage.reload();
    await expect(
      memberPage.getByRole('heading', { name: 'We couldn’t find that list.' }),
    ).toBeVisible();
    await expect(memberPage.getByText('Shared weekend', { exact: true })).toHaveCount(0);
    await expect(memberPage.getByText('Member edited', { exact: true })).toHaveCount(0);
    await expect(memberPage.getByText('No lists yet')).toBeVisible();
    await expect(sidebarListLink(memberPage, 'Shared weekend')).toHaveCount(0);
    await expect(sidebar(memberPage)).toBeVisible();
    await memberContext.close();
  });
});
