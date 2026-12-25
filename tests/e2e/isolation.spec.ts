import { test, expect } from '@playwright/test';
import {
  apiCreateItem,
  apiCreateList,
  apiGetRow,
  apiSignUp,
  hasSupabaseEnv,
  isDenied,
  logInThroughUi,
  restRequest,
  returnedRows,
  sidebar,
  sidebarListLink,
  uniqueEmail,
  wasBlocked,
} from './helpers';

// These tests talk directly to the Supabase project (never through the UI for
// the attacks) so they prove the database itself enforces ownership.

test.describe('database-enforced isolation', () => {
  test.skip(
    !hasSupabaseEnv(),
    'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (in .env.local or the environment).',
  );

  test('anonymous callers cannot read or write the user tables, while the keepalive RPC stays available', async () => {
    const attempts: Array<{ method: 'GET' | 'POST'; path: string; body?: unknown }> = [
      { method: 'GET', path: 'lists?select=*' },
      { method: 'GET', path: 'items?select=*' },
      { method: 'GET', path: 'list_shares?select=*' },
      { method: 'POST', path: 'lists', body: { name: 'anonymous list' } },
      {
        method: 'POST',
        path: 'items',
        body: {
          list_id: '00000000-0000-0000-0000-000000000000',
          text: 'anonymous item',
        },
      },
      {
        method: 'POST',
        path: 'list_shares',
        body: {
          list_id: '00000000-0000-0000-0000-000000000000',
          user_id: '00000000-0000-0000-0000-000000000000',
          email: 'anon@example.com',
        },
      },
    ];

    for (const attempt of attempts) {
      const result = await restRequest(attempt.path, {
        method: attempt.method,
        body: attempt.body,
      });
      expect(
        isDenied(result),
        `anon ${attempt.method} ${attempt.path} should be denied (got ${result.status})`,
      ).toBe(true);
      expect(result.text).not.toContain('anonymous list');
    }

    const patch = await restRequest(
      'lists?id=eq.00000000-0000-0000-0000-000000000000',
      { method: 'PATCH', body: { name: 'tampered' } },
    );
    expect(isDenied(patch), `anon PATCH lists should be denied (got ${patch.status})`).toBe(true);

    const remove = await restRequest(
      'items?id=eq.00000000-0000-0000-0000-000000000000',
      { method: 'DELETE' },
    );
    expect(isDenied(remove), `anon DELETE items should be denied (got ${remove.status})`).toBe(
      true,
    );

    const sharesWrite = await restRequest('list_shares', {
      method: 'POST',
      body: {
        list_id: '00000000-0000-0000-0000-000000000000',
        user_id: '00000000-0000-0000-0000-000000000000',
        email: 'anon@example.com',
      },
    });
    expect(
      isDenied(sharesWrite),
      `anon POST list_shares should be denied (got ${sharesWrite.status})`,
    ).toBe(true);

    for (const rpcName of ['share_list', 'unshare_list', 'reorder_items']) {
      const rpc = await restRequest(`rpc/${rpcName}`, { method: 'POST', body: {} });
      // Without an EXECUTE grant PostgREST either refuses (401/403) or does
      // not expose the function at all (404); neither can run any query.
      expect(
        [401, 403, 404].includes(rpc.status),
        `anon rpc/${rpcName} should be blocked (got ${rpc.status}: ${rpc.text})`,
      ).toBe(true);
    }

    // The cron function calls this RPC with the public key and no user session.
    const rpc = await restRequest('rpc/keepalive', { method: 'POST', body: {} });
    expect(rpc.status).toBe(200);
    expect(rpc.data).toBe(true);
  });

  test('another signed-in user cannot read, change, delete, or extend the first user’s data through the REST API', async ({
    page,
    browser,
  }) => {
    const alice = await apiSignUp(uniqueEmail('alice'));
    const bob = await apiSignUp(uniqueEmail('bob'));

    const stamp = Date.now();
    const listName = `Alice private ${stamp}`;
    const itemText = `Alice secret ${stamp}`;
    const aliceList = await apiCreateList(alice, listName);
    const aliceItem = await apiCreateItem(alice, aliceList.id, itemText);

    // 1. Bob cannot read Alice's list or items, even when guessing exact ids.
    const bobReadsList = await restRequest(
      `lists?select=id,name,user_id&id=eq.${aliceList.id}`,
      { token: bob.accessToken },
    );
    expect(
      wasBlocked(bobReadsList),
      `Bob read Alice's list: ${bobReadsList.status} ${bobReadsList.text}`,
    ).toBe(true);
    expect(bobReadsList.text).not.toContain(listName);

    const bobReadsItems = await restRequest(
      `items?select=id,text,list_id&list_id=eq.${aliceList.id}`,
      { token: bob.accessToken },
    );
    expect(
      wasBlocked(bobReadsItems),
      `Bob read Alice's items: ${bobReadsItems.status} ${bobReadsItems.text}`,
    ).toBe(true);
    expect(bobReadsItems.text).not.toContain(itemText);

    const bobReadsEverything = await restRequest('lists?select=id,name,user_id', {
      token: bob.accessToken,
    });
    expect(bobReadsEverything.status).toBe(200);
    expect(bobReadsEverything.text).not.toContain(listName);
    expect(returnedRows(bobReadsEverything)).toHaveLength(0);

    // 2. Bob cannot rename or delete Alice's list or edit/delete her item.
    const bobRenamesList = await restRequest(`lists?id=eq.${aliceList.id}`, {
      method: 'PATCH',
      token: bob.accessToken,
      body: { name: 'Hacked by Bob' },
      prefer: 'return=representation',
    });
    expect(
      wasBlocked(bobRenamesList),
      `Bob renamed Alice's list: ${bobRenamesList.status} ${bobRenamesList.text}`,
    ).toBe(true);

    const bobEditsItem = await restRequest(`items?id=eq.${aliceItem.id}`, {
      method: 'PATCH',
      token: bob.accessToken,
      body: { text: 'Hacked item', done: true },
      prefer: 'return=representation',
    });
    expect(
      wasBlocked(bobEditsItem),
      `Bob edited Alice's item: ${bobEditsItem.status} ${bobEditsItem.text}`,
    ).toBe(true);

    const bobDeletesItem = await restRequest(`items?id=eq.${aliceItem.id}`, {
      method: 'DELETE',
      token: bob.accessToken,
      prefer: 'return=representation',
    });
    expect(
      wasBlocked(bobDeletesItem),
      `Bob deleted Alice's item: ${bobDeletesItem.status} ${bobDeletesItem.text}`,
    ).toBe(true);

    const bobDeletesList = await restRequest(`lists?id=eq.${aliceList.id}`, {
      method: 'DELETE',
      token: bob.accessToken,
      prefer: 'return=representation',
    });
    expect(
      wasBlocked(bobDeletesList),
      `Bob deleted Alice's list: ${bobDeletesList.status} ${bobDeletesList.text}`,
    ).toBe(true);

    // 3. Bob cannot plant an item inside Alice's list (RLS + composite FK).
    const bobInjectsItem = await restRequest('items', {
      method: 'POST',
      token: bob.accessToken,
      body: { list_id: aliceList.id, text: 'Injected by Bob' },
      prefer: 'return=representation',
    });
    expect(
      bobInjectsItem.ok,
      `Bob injected an item: ${bobInjectsItem.status} ${bobInjectsItem.text}`,
    ).toBe(false);
    expect(bobInjectsItem.status).toBeGreaterThanOrEqual(400);

    // 4. Bob cannot create a list that claims to belong to Alice.
    const bobSpoofsList = await restRequest('lists', {
      method: 'POST',
      token: bob.accessToken,
      body: { name: 'Spoofed by Bob', user_id: alice.userId },
      prefer: 'return=representation',
    });
    expect(
      bobSpoofsList.ok,
      `Bob created a list for Alice: ${bobSpoofsList.status} ${bobSpoofsList.text}`,
    ).toBe(false);
    expect(bobSpoofsList.status).toBeGreaterThanOrEqual(400);

    // 5. Alice's data is completely intact when fetched with her own token.
    const aliceListAfter = await apiGetRow(alice, 'lists', aliceList.id);
    expect(aliceListAfter).toMatchObject({
      id: aliceList.id,
      name: listName,
      user_id: alice.userId,
    });
    const aliceItemAfter = await apiGetRow(alice, 'items', aliceItem.id);
    expect(aliceItemAfter).toMatchObject({
      id: aliceItem.id,
      list_id: aliceList.id,
      text: itemText,
      done: false,
      user_id: alice.userId,
    });
    const aliceItemsInList = await restRequest(
      `items?select=id,text&list_id=eq.${aliceList.id}`,
      { token: alice.accessToken },
    );
    expect(aliceItemsInList.status).toBe(200);
    expect(returnedRows(aliceItemsInList)).toHaveLength(1);
    expect(aliceItemsInList.text).not.toContain('Injected by Bob');

    // 6. In the real UI, Alice still sees her data and Bob sees none of it.
    await logInThroughUi(page, alice.email, alice.password);
    const aliceListLink = sidebarListLink(page, listName);
    await expect(aliceListLink).toBeVisible();
    await expect(page.getByText('No lists yet')).toHaveCount(0);
    await aliceListLink.click();
    await expect(page.getByRole('heading', { level: 1, name: listName })).toBeVisible();
    await expect(page.getByText(itemText, { exact: true })).toBeVisible();

    const baseURL =
      (test.info().project.use.baseURL as string | undefined) ?? 'http://127.0.0.1:4173';
    const bobContext = await browser.newContext({ baseURL });
    const bobPage = await bobContext.newPage();
    await logInThroughUi(bobPage, bob.email, bob.password);
    await expect(bobPage.getByText('No lists yet')).toBeVisible();
    await expect(sidebar(bobPage)).not.toContainText(listName);

    // Typing Alice's list URL as Bob ends in a friendly not-found state.
    await bobPage.goto(`/lists/${aliceList.id}`);
    await expect(
      bobPage.getByRole('heading', { name: 'We couldn’t find that list.' }),
    ).toBeVisible();
    await expect(bobPage.getByText(listName, { exact: true })).toHaveCount(0);
    await expect(bobPage.getByText(itemText, { exact: true })).toHaveCount(0);
    await expect(sidebar(bobPage)).not.toContainText(listName);
    await bobContext.close();
  });

  test('column grants stop owners from moving items between lists or reassigning ownership', async () => {
    const alice = await apiSignUp(uniqueEmail('owner'));
    const bob = await apiSignUp(uniqueEmail('other'));

    const stamp = Date.now();
    const listOne = await apiCreateList(alice, `Owner list A ${stamp}`);
    const listTwo = await apiCreateList(alice, `Owner list B ${stamp}`);
    const item = await apiCreateItem(alice, listOne.id, 'Owned item');

    // Moving an item to another of Alice's own lists is not an allowed column.
    const moveItem = await restRequest(`items?id=eq.${item.id}`, {
      method: 'PATCH',
      token: alice.accessToken,
      body: { list_id: listTwo.id },
      prefer: 'return=representation',
    });
    expect(
      moveItem.ok && returnedRows(moveItem).length > 0,
      `list_id should not be updatable: ${moveItem.status} ${moveItem.text}`,
    ).toBe(false);

    // Ownership columns cannot be changed by an update…
    const giveList = await restRequest(`lists?id=eq.${listOne.id}`, {
      method: 'PATCH',
      token: alice.accessToken,
      body: { user_id: bob.userId },
      prefer: 'return=representation',
    });
    expect(
      giveList.ok && returnedRows(giveList).length > 0,
      `lists.user_id should not be updatable: ${giveList.status} ${giveList.text}`,
    ).toBe(false);

    const giveItem = await restRequest(`items?id=eq.${item.id}`, {
      method: 'PATCH',
      token: alice.accessToken,
      body: { user_id: bob.userId },
      prefer: 'return=representation',
    });
    expect(
      giveItem.ok && returnedRows(giveItem).length > 0,
      `items.user_id should not be updatable: ${giveItem.status} ${giveItem.text}`,
    ).toBe(false);

    // …and cannot be supplied on insert either.
    const spoofItem = await restRequest('items', {
      method: 'POST',
      token: alice.accessToken,
      body: { list_id: listOne.id, text: 'Spoofed owner', user_id: bob.userId },
      prefer: 'return=representation',
    });
    expect(
      spoofItem.ok,
      `items.user_id should not be insertable: ${spoofItem.status} ${spoofItem.text}`,
    ).toBe(false);
    expect(spoofItem.status).toBeGreaterThanOrEqual(400);

    const spoofList = await restRequest('lists', {
      method: 'POST',
      token: alice.accessToken,
      body: { name: 'Spoofed owner list', user_id: bob.userId },
      prefer: 'return=representation',
    });
    expect(
      spoofList.ok,
      `lists.user_id should not be insertable: ${spoofList.status} ${spoofList.text}`,
    ).toBe(false);
    expect(spoofList.status).toBeGreaterThanOrEqual(400);

    // Manual position is triggers/RPC-only: clients cannot set or change it.
    const spoofPositionUpdate = await restRequest(`items?id=eq.${item.id}`, {
      method: 'PATCH',
      token: alice.accessToken,
      body: { position: 1 },
      prefer: 'return=representation',
    });
    expect(
      isDenied(spoofPositionUpdate),
      `items.position should not be updatable: ${spoofPositionUpdate.status} ${spoofPositionUpdate.text}`,
    ).toBe(true);

    const spoofPositionInsert = await restRequest('items', {
      method: 'POST',
      token: alice.accessToken,
      body: { list_id: listOne.id, text: 'Spoofed order', position: 5 },
      prefer: 'return=representation',
    });
    expect(
      isDenied(spoofPositionInsert),
      `items.position should not be insertable: ${spoofPositionInsert.status} ${spoofPositionInsert.text}`,
    ).toBe(true);

    // Due dates are an allowed, optional column on insert and update.
    const datedInsert = await restRequest('items', {
      method: 'POST',
      token: alice.accessToken,
      body: { list_id: listOne.id, text: 'Dated item', due_date: '2026-12-31' },
      prefer: 'return=representation',
    });
    expect(datedInsert.status).toBe(201);
    const [datedItem] = returnedRows(datedInsert) as Array<{
      id: string;
      due_date: string | null;
      position: number;
    }>;
    expect(datedItem.due_date).toBe('2026-12-31');
    // The insert trigger puts new items at the end, ignoring any client value.
    expect(datedItem.position).toBeGreaterThan(0);

    const datedUpdate = await restRequest(`items?id=eq.${item.id}`, {
      method: 'PATCH',
      token: alice.accessToken,
      body: { due_date: '2026-12-24' },
      prefer: 'return=representation',
    });
    expect(datedUpdate.status).toBe(200);
    expect(returnedRows(datedUpdate)[0]).toMatchObject({ due_date: '2026-12-24' });

    const invalidDate = await restRequest(`items?id=eq.${item.id}`, {
      method: 'PATCH',
      token: alice.accessToken,
      body: { due_date: 'not-a-date' },
    });
    expect(invalidDate.ok).toBe(false);

    // Nothing changed for Alice or Bob.
    const itemAfter = await apiGetRow(alice, 'items', item.id);
    expect(itemAfter).toMatchObject({
      id: item.id,
      list_id: listOne.id,
      user_id: alice.userId,
      text: 'Owned item',
    });
    const listAfter = await apiGetRow(alice, 'lists', listOne.id);
    expect(listAfter).toMatchObject({
      id: listOne.id,
      user_id: alice.userId,
      name: listOne.name,
    });

    const bobItems = await restRequest(`items?select=id&user_id=eq.${bob.userId}`, {
      token: bob.accessToken,
    });
    expect(bobItems.status).toBe(200);
    expect(returnedRows(bobItems)).toHaveLength(0);

    const bobLists = await restRequest(`lists?select=id&user_id=eq.${bob.userId}`, {
      token: bob.accessToken,
    });
    expect(bobLists.status).toBe(200);
    expect(returnedRows(bobLists)).toHaveLength(0);
  });
});
