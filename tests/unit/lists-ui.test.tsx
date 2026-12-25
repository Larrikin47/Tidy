import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fake } from './fakeSupabase';

vi.mock('../../src/lib/env', () => ({
  isSupabaseConfigured: true,
  supabaseUrl: 'https://test.supabase.co',
  supabaseAnonKey: 'test-anon-key',
  MISSING_CONFIG_MESSAGE: 'Missing Supabase configuration.',
}));

vi.mock('../../src/lib/supabase', async () => {
  const module = await import('./fakeSupabase');
  return { supabase: module.fake };
});

import { App } from '../../src/App';

const EMAIL = 'ada@example.com';
const PASSWORD = 'correct-horse';
const NETWORK_MESSAGE =
  'We couldn’t reach the server. Check your connection and try again.';

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  return render(<App />);
}

function sidebar() {
  return screen.getByRole('complementary', { name: 'Your lists and account' });
}

function sidebarListLink(name: string | RegExp) {
  return within(sidebar()).getByRole('link', { name });
}

function sidebarListNames() {
  return within(sidebar())
    .queryAllByRole('link')
    .filter((link) => link.classList.contains('list-link'))
    .map((link) => link.querySelector('.list-link-name')?.textContent ?? '');
}

function region(name: 'To do' | 'Done') {
  return screen.getByRole('region', { name });
}

function queryRegion(name: 'To do' | 'Done') {
  return screen.queryByRole('region', { name });
}

function listMeta() {
  return document.querySelector('.list-meta') as HTMLElement;
}

function itemTextsIn(container: HTMLElement) {
  return within(container)
    .queryAllByRole('listitem')
    .map((item) => item.querySelector('.item-text')?.textContent ?? '');
}

function seedAccountWithList(listName = 'Weekend', password = PASSWORD) {
  fake.seedUser(EMAIL, password);
  const list = fake.seedList(EMAIL, listName);
  fake.setSessionFor(EMAIL);
  return list;
}

describe('lists and items', () => {
  beforeEach(() => {
    fake.reset();
    document.title = 'Tidy';
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('creates a list from the empty state, adds items, validates empty input, and keeps an open count in the sidebar', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    fake.setSessionFor(EMAIL);
    const user = userEvent.setup();
    renderAt('/');

    expect(
      await screen.findByRole('heading', { name: 'A clear head starts with a short list.' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('No lists yet')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How Tidy works' })).toBeInTheDocument();

    const newListInput = screen.getByLabelText('New list');
    const createListButton = screen.getByRole('button', { name: 'Create list' });

    await user.click(createListButton);
    expect(screen.getByText('Enter a name for your list.')).toBeInTheDocument();
    expect(newListInput).toHaveFocus();
    expect(fake.lists).toHaveLength(0);

    await user.type(newListInput, '  Weekend  ');
    expect(screen.queryByText('Enter a name for your list.')).not.toBeInTheDocument();
    await user.click(createListButton);

    expect(
      await screen.findByRole('heading', { name: 'Weekend' }),
    ).toBeInTheDocument();
    expect(fake.lists).toHaveLength(1);
    expect(fake.lists[0].name).toBe('Weekend');
    expect(window.location.pathname).toBe(`/lists/${fake.lists[0].id}`);
    expect(newListInput).toHaveValue('');
    expect(sidebarListNames()).toEqual(['Weekend']);

    const listLink = sidebarListLink(/Weekend/);
    expect(within(listLink).getByLabelText('0 open items')).toHaveTextContent('0 open');
    expect(screen.getByRole('heading', { name: 'Nothing on this list yet' })).toBeInTheDocument();
    expect(within(listMeta()).getByText('0 open')).toBeInTheDocument();
    expect(within(listMeta()).getByText('0 done')).toBeInTheDocument();

    const addInput = screen.getByRole('textbox', { name: 'Add an item' });
    const addButton = screen.getByRole('button', { name: 'Add item' });

    await user.click(addButton);
    expect(screen.getByText('Enter an item first.')).toBeInTheDocument();
    expect(addInput).toHaveFocus();
    expect(fake.items).toHaveLength(0);

    await user.type(addInput, 'Buy milk{Enter}');
    expect(await screen.findByText('Buy milk')).toBeInTheDocument();
    expect(addInput).toHaveValue('');
    expect(addInput).toHaveFocus();
    expect(within(sidebarListLink(/Weekend/)).getByLabelText('1 open item')).toHaveTextContent(
      '1 open',
    );

    await user.type(addInput, 'Call bank');
    await user.click(addButton);
    expect(await screen.findByText('Call bank')).toBeInTheDocument();
    expect(addInput).toHaveValue('');

    expect(within(sidebarListLink(/Weekend/)).getByLabelText('2 open items')).toBeInTheDocument();
    expect(within(listMeta()).getByText('2 open')).toBeInTheDocument();
    expect(within(listMeta()).getByText('0 done')).toBeInTheDocument();
    expect(itemTextsIn(region('To do'))).toEqual(['Buy milk', 'Call bank']);
    expect(queryRegion('Done')).not.toBeInTheDocument();
    expect(screen.queryByText('Nothing on this list yet')).not.toBeInTheDocument();
  });

  it('ticks an item off, moves it below open items, updates counts, and can undo', async () => {
    const list = seedAccountWithList();
    fake.seedItem(EMAIL, list.id, 'Buy milk');
    fake.seedItem(EMAIL, list.id, 'Call bank');
    fake.seedItem(EMAIL, list.id, 'Post letter');
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    expect(itemTextsIn(region('To do'))).toEqual(['Buy milk', 'Call bank', 'Post letter']);
    expect(queryRegion('Done')).not.toBeInTheDocument();
    expect(within(sidebarListLink(/Weekend/)).getByLabelText('3 open items')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Mark “Call bank” as done' }));

    expect(await screen.findByRole('region', { name: 'Done' })).toBeInTheDocument();
    expect(itemTextsIn(region('To do'))).toEqual(['Buy milk', 'Post letter']);
    expect(itemTextsIn(region('Done'))).toEqual(['Call bank']);

    const doneRow = within(region('Done')).getByText('Call bank').closest('li');
    expect(doneRow).toHaveClass('is-done');
    expect(doneRow).toHaveAttribute('data-done', 'true');
    expect(
      within(region('Done')).getByRole('checkbox', { name: 'Mark “Call bank” as not done' }),
    ).toBeChecked();
    expect(within(sidebarListLink(/Weekend/)).getByLabelText('2 open items')).toBeInTheDocument();
    expect(within(listMeta()).getByText('2 open')).toBeInTheDocument();
    expect(within(listMeta()).getByText('1 done')).toBeInTheDocument();

    // Undo: the item returns to its creation-order spot among the open items.
    await user.click(
      within(region('Done')).getByRole('checkbox', { name: 'Mark “Call bank” as not done' }),
    );

    await waitFor(() => expect(queryRegion('Done')).not.toBeInTheDocument());
    expect(itemTextsIn(region('To do'))).toEqual(['Buy milk', 'Call bank', 'Post letter']);
    expect(
      screen.getByRole('checkbox', { name: 'Mark “Call bank” as done' }),
    ).not.toBeChecked();
    expect(within(sidebarListLink(/Weekend/)).getByLabelText('3 open items')).toBeInTheDocument();

    // Tick everything off: open section disappears and a reassuring banner appears.
    await user.click(screen.getByRole('checkbox', { name: 'Mark “Buy milk” as done' }));
    await user.click(screen.getByRole('checkbox', { name: 'Mark “Call bank” as done' }));
    await user.click(screen.getByRole('checkbox', { name: 'Mark “Post letter” as done' }));

    expect(await screen.findByText('All done here. Nicely cleared.')).toBeInTheDocument();
    expect(queryRegion('To do')).not.toBeInTheDocument();
    expect(itemTextsIn(region('Done'))).toEqual(['Buy milk', 'Call bank', 'Post letter']);
    expect(within(sidebarListLink(/Weekend/)).getByLabelText('0 open items')).toBeInTheDocument();
    expect(within(listMeta()).getByText('0 open')).toBeInTheDocument();
    expect(within(listMeta()).getByText('3 done')).toBeInTheDocument();
  });

  it('validates, edits, cancels, and deletes an item', async () => {
    const list = seedAccountWithList();
    fake.seedItem(EMAIL, list.id, 'Book the car');
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    expect(await screen.findByText('Book the car')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit item: Book the car' }));
    const editInput = screen.getByLabelText('Edit item text');
    expect(editInput).toHaveValue('Book the car');
    expect(editInput).toHaveFocus();

    await user.clear(editInput);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter an item first.')).toBeInTheDocument();
    expect(screen.getByLabelText('Edit item text')).toHaveFocus();
    expect(fake.items[0].text).toBe('Book the car');

    await user.type(screen.getByLabelText('Edit item text'), '  Book the ferry  ');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Book the ferry')).toBeInTheDocument();
    expect(screen.queryByLabelText('Edit item text')).not.toBeInTheDocument();
    expect(fake.items[0].text).toBe('Book the ferry');
    expect(within(sidebarListLink(/Weekend/)).getByLabelText('1 open item')).toBeInTheDocument();

    // Escape cancels without saving.
    await user.click(screen.getByRole('button', { name: 'Edit item: Book the ferry' }));
    const reopened = screen.getByLabelText('Edit item text');
    await user.clear(reopened);
    await user.type(reopened, 'Discard me{Escape}');
    expect(screen.queryByLabelText('Edit item text')).not.toBeInTheDocument();
    expect(screen.getByText('Book the ferry')).toBeInTheDocument();
    expect(fake.items[0].text).toBe('Book the ferry');

    await user.click(screen.getByRole('button', { name: 'Delete item: Book the ferry' }));

    await waitFor(() =>
      expect(screen.queryByText('Book the ferry')).not.toBeInTheDocument(),
    );
    expect(fake.items).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'Nothing on this list yet' })).toBeInTheDocument();
    expect(within(sidebarListLink(/Weekend/)).getByLabelText('0 open items')).toBeInTheDocument();
  });

  it('renames a list, validates the name, cancels with Escape, and deletes with confirmation', async () => {
    const list = seedAccountWithList();
    fake.seedItem(EMAIL, list.id, 'Book the car');
    fake.seedItem(EMAIL, list.id, 'Pack the tent', true);
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const renameInput = screen.getByLabelText('List name');
    expect(renameInput).toHaveValue('Weekend');
    expect(renameInput).toHaveFocus();

    await user.clear(renameInput);
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByText('Enter a name for your list.')).toBeInTheDocument();
    expect(screen.getByLabelText('List name')).toHaveFocus();
    expect(fake.lists[0].name).toBe('Weekend');

    await user.type(screen.getByLabelText('List name'), '  Long weekend  ');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(
      await screen.findByRole('heading', { name: 'Long weekend' }),
    ).toBeInTheDocument();
    expect(fake.lists[0].name).toBe('Long weekend');
    expect(sidebarListNames()).toEqual(['Long weekend']);
    await waitFor(() => expect(document.title).toBe('Long weekend · Tidy'));
    // Renaming keeps the items and the selection.
    expect(window.location.pathname).toBe(`/lists/${list.id}`);
    expect(itemTextsIn(region('To do'))).toEqual(['Book the car']);
    expect(itemTextsIn(region('Done'))).toEqual(['Pack the tent']);

    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const reopened = screen.getByLabelText('List name');
    await user.clear(reopened);
    await user.type(reopened, 'Something else{Escape}');
    expect(
      await screen.findByRole('heading', { name: 'Long weekend' }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('List name')).not.toBeInTheDocument();
    expect(fake.lists[0].name).toBe('Long weekend');

    const dialog = document.querySelector('dialog.confirm-dialog') as HTMLDialogElement;
    expect(dialog).toBeTruthy();
    expect(dialog).not.toHaveAttribute('open');

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(dialog).toHaveAttribute('open');
    expect(
      within(dialog).getByRole('heading', { name: 'Delete this list?' }),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent('“Long weekend” and its 2 items');

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(dialog).not.toHaveAttribute('open');
    expect(fake.lists).toHaveLength(1);
    expect(window.location.pathname).toBe(`/lists/${list.id}`);

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(dialog).toHaveAttribute('open');
    await user.click(within(dialog).getByRole('button', { name: 'Delete list' }));

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(
      await screen.findByRole('heading', { name: 'A clear head starts with a short list.' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'How Tidy works' })).toBeInTheDocument();
    expect(screen.getByText('No lists yet')).toBeInTheDocument();
    expect(sidebarListNames()).toEqual([]);
    expect(fake.lists).toHaveLength(0);
    expect(fake.items).toHaveLength(0);
    expect(document.querySelector('dialog.confirm-dialog')).toBeNull();
  });

  it('shows load errors with a retry, and keeps existing data visible if a refresh fails', async () => {
    const list = seedAccountWithList();
    fake.seedItem(EMAIL, list.id, 'Book the car');
    fake.queueDataThrow('select', new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    expect(
      await screen.findByRole('heading', { name: 'We couldn’t load your lists.' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(NETWORK_MESSAGE).length).toBeGreaterThanOrEqual(1);
    expect(within(sidebar()).getByText('Couldn’t load your lists')).toBeInTheDocument();
    expect(screen.queryByText('Book the car')).not.toBeInTheDocument();

    await user.click(within(screen.getByRole('main')).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    expect(screen.getByText('Book the car')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load your lists')).not.toBeInTheDocument();

    fake.queueDataError('select', { message: 'server exploded' });
    await user.click(screen.getByRole('button', { name: 'Refresh lists' }));

    expect(
      await screen.findByText('We couldn’t refresh your lists. Please try again.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Book the car')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh lists' })).toBeEnabled();
  });

  it('recovers from a rejected list creation and keeps the form usable', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    fake.setSessionFor(EMAIL);
    const user = userEvent.setup();
    renderAt('/');
    await screen.findByText('No lists yet');

    fake.queueDataThrow('insert', new TypeError('Failed to fetch'));
    const newListInput = screen.getByLabelText('New list');
    await user.type(newListInput, 'Errands');
    await user.click(screen.getByRole('button', { name: 'Create list' }));

    expect(await screen.findByText(NETWORK_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText('New list')).toHaveValue('Errands');
    expect(screen.getByRole('button', { name: 'Create list' })).toBeEnabled();
    await waitFor(() => expect(screen.getByLabelText('New list')).toHaveFocus());
    expect(fake.lists).toHaveLength(0);
    expect(window.location.pathname).toBe('/');

    await user.click(screen.getByRole('button', { name: 'Create list' }));
    expect(await screen.findByRole('heading', { name: 'Errands' })).toBeInTheDocument();
    expect(fake.lists).toHaveLength(1);
  });

  it('recovers from a rejected add-item request and keeps the text for another try', async () => {
    const list = seedAccountWithList();
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);
    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();

    fake.queueDataThrow('insert', new TypeError('Failed to fetch'));
    const addInput = screen.getByRole('textbox', { name: 'Add an item' });
    await user.type(addInput, 'Walk the dog');
    await user.click(screen.getByRole('button', { name: 'Add item' }));

    expect(await screen.findByText(NETWORK_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Add an item' })).toHaveValue('Walk the dog');
    expect(screen.getByRole('button', { name: 'Add item' })).toBeEnabled();
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Add an item' })).toHaveFocus(),
    );
    expect(screen.queryByText('Walk the dog', { selector: '.item-text' })).not.toBeInTheDocument();
    expect(fake.items).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Add item' }));
    expect(await screen.findByText('Walk the dog')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Add an item' })).toHaveValue('');
    expect(fake.items).toHaveLength(1);
  });

  it('rolls back an optimistic tick when the update is rejected and reports it in a toast', async () => {
    const list = seedAccountWithList();
    fake.seedItem(EMAIL, list.id, 'Book the car');
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);
    expect(await screen.findByText('Book the car')).toBeInTheDocument();

    fake.queueDataThrow('update', new TypeError('Failed to fetch'));
    await user.click(screen.getByRole('checkbox', { name: 'Mark “Book the car” as done' }));

    expect(await screen.findByText(NETWORK_MESSAGE)).toBeInTheDocument();
    await waitFor(() => {
      const checkbox = screen.getByRole('checkbox', { name: 'Mark “Book the car” as done' });
      expect(checkbox).not.toBeChecked();
      expect(checkbox).toBeEnabled();
    });
    expect(queryRegion('Done')).not.toBeInTheDocument();
    expect(itemTextsIn(region('To do'))).toEqual(['Book the car']);
    expect(within(sidebarListLink(/Weekend/)).getByLabelText('1 open item')).toBeInTheDocument();
    expect(fake.items[0].done).toBe(false);
  });

  it('surfaces rename, edit, delete-item, and delete-list failures while keeping the data and re-enabling controls', async () => {
    const list = seedAccountWithList();
    fake.seedItem(EMAIL, list.id, 'Book the car');
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);
    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();

    // Rename rejected
    fake.queueDataThrow('update', new TypeError('Failed to fetch'));
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const renameInput = screen.getByLabelText('List name');
    await user.clear(renameInput);
    await user.type(renameInput, 'Long weekend');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(await screen.findByText(NETWORK_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText('List name')).toHaveValue('Long weekend');
    expect(screen.getByRole('button', { name: 'Save name' })).toBeEnabled();
    expect(fake.lists[0].name).toBe('Weekend');
    expect(sidebarListNames()).toEqual(['Weekend']);
    await user.click(
      within(renameInput.closest('form') as HTMLFormElement).getByRole('button', { name: 'Cancel' }),
    );
    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();

    // Edit rejected
    fake.queueDataThrow('update', new TypeError('Failed to fetch'));
    await user.click(screen.getByRole('button', { name: 'Edit item: Book the car' }));
    const editInput = screen.getByLabelText('Edit item text');
    await user.clear(editInput);
    await user.type(editInput, 'Book the ferry');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(NETWORK_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText('Edit item text')).toHaveValue('Book the ferry');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(fake.items[0].text).toBe('Book the car');
    await user.click(
      within(editInput.closest('form') as HTMLFormElement).getByRole('button', { name: 'Cancel' }),
    );
    expect(screen.getByText('Book the car')).toBeInTheDocument();

    // Delete item rejected
    fake.queueDataError('delete', { message: 'permission denied' });
    await user.click(screen.getByRole('button', { name: 'Delete item: Book the car' }));
    expect(
      await screen.findByText('We couldn’t delete that item. Please try again.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Book the car')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Delete item: Book the car' }),
    ).toBeEnabled();
    expect(fake.items).toHaveLength(1);

    // Delete list rejected (dialog closes, toast explains, list stays put)
    fake.queueDataThrow('delete', new TypeError('Failed to fetch'));
    const dialog = document.querySelector('dialog.confirm-dialog') as HTMLDialogElement;
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(dialog).toHaveAttribute('open');
    await user.click(within(dialog).getByRole('button', { name: 'Delete list' }));

    expect(await screen.findByText(NETWORK_MESSAGE)).toBeInTheDocument();
    await waitFor(() => expect(dialog).not.toHaveAttribute('open'));
    expect(window.location.pathname).toBe(`/lists/${list.id}`);
    expect(screen.getByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    expect(screen.getByText('Book the car')).toBeInTheDocument();
    expect(fake.lists).toHaveLength(1);
    expect(fake.items).toHaveLength(1);
  });

  it('only loads the signed-in user’s data and refuses to show another user’s list by URL', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    fake.seedUser('grace@example.com', 'grace-password');
    const adaList = fake.seedList(EMAIL, 'Ada weekend');
    fake.seedItem(EMAIL, adaList.id, 'Ada item');
    const graceList = fake.seedList('grace@example.com', 'Grace secrets');
    fake.seedItem('grace@example.com', graceList.id, 'Grace secret item');
    fake.setSessionFor(EMAIL);
    fake.dataCalls = [];
    const user = userEvent.setup();

    const first = renderAt('/');
    const aside = await screen.findByRole('complementary', {
      name: 'Your lists and account',
    });
    expect(await within(aside).findByRole('link', { name: /Ada weekend/ })).toBeInTheDocument();
    expect(sidebarListNames()).toEqual(['Ada weekend']);
    expect(screen.queryByText('Grace secrets')).not.toBeInTheDocument();
    expect(screen.queryByText('Grace secret item')).not.toBeInTheDocument();
    expect(fake.dataCalls.length).toBeGreaterThan(0);
    // RLS returns only lists the signed-in user can access; the client never
    // asks for another account’s rows by id or user_id.
    const listReads = fake.dataCalls.filter((call) => call.table === 'lists');
    expect(listReads.length).toBeGreaterThan(0);
    expect(listReads.every((call) => call.action === 'select')).toBe(true);
    expect(fake.dataCalls.every((call) => call.action === 'select')).toBe(true);
    first.unmount();

    // Guessing another user's private list URL reveals nothing about it.
    renderAt(`/lists/${graceList.id}`);
    expect(
      await screen.findByRole('heading', { name: 'We couldn’t find that list.' }),
    ).toBeInTheDocument();
    expect(screen.getByText('It may have been deleted, or it belongs to someone else.')).toBeInTheDocument();
    expect(screen.queryByText('Grace secrets')).not.toBeInTheDocument();
    expect(screen.queryByText('Grace secret item')).not.toBeInTheDocument();
    expect(sidebarListNames()).toEqual(['Ada weekend']);
    expect(fake.dataCalls.every((call) => call.action === 'select')).toBe(true);

    // Navigating back to the home page still shows only Ada's data.
    await user.click(screen.getByRole('link', { name: 'Back to your lists' }));
    expect(await screen.findByRole('heading', { name: 'Pick up where you left off.' })).toBeInTheDocument();
    expect(screen.queryByText('Grace secrets')).not.toBeInTheDocument();
  });

  it('drops all private state on logout and never mixes data when a different account logs in', async () => {
    fake.seedUser(EMAIL, PASSWORD);
    fake.seedUser('grace@example.com', 'grace-password');
    const adaList = fake.seedList(EMAIL, 'Ada weekend');
    fake.seedItem(EMAIL, adaList.id, 'Ada item');
    const graceList = fake.seedList('grace@example.com', 'Grace secrets');
    fake.seedItem('grace@example.com', graceList.id, 'Grace secret item');
    fake.setSessionFor(EMAIL);
    const user = userEvent.setup();
    renderAt(`/lists/${adaList.id}`);

    expect(await screen.findByRole('heading', { name: 'Ada weekend' })).toBeInTheDocument();
    expect(screen.getByText('Ada item')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Log out' }));
    expect(
      await screen.findByRole('heading', { name: 'Log in to Tidy' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Ada weekend')).not.toBeInTheDocument();
    expect(screen.queryByText('Ada item')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('complementary', { name: 'Your lists and account' }),
    ).not.toBeInTheDocument();

    fake.dataCalls = [];
    await user.type(screen.getByLabelText('Email'), 'grace@example.com');
    await user.type(screen.getByLabelText('Password'), 'grace-password');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Log in to Tidy' })).not.toBeInTheDocument(),
    );
    const graceSidebar = await screen.findByRole('complementary', {
      name: 'Your lists and account',
    });
    expect(
      await within(graceSidebar).findByRole('link', { name: /Grace secrets/ }),
    ).toBeInTheDocument();
    expect(sidebarListNames()).toEqual(['Grace secrets']);
    expect(screen.queryByText('Ada weekend')).not.toBeInTheDocument();
    expect(screen.queryByText('Ada item')).not.toBeInTheDocument();

    if (window.location.pathname === `/lists/${adaList.id}`) {
      // The saved "from" path still points at Ada's list, which Grace cannot see.
      expect(
        await screen.findByRole('heading', { name: 'We couldn’t find that list.' }),
      ).toBeInTheDocument();
    }

    await user.click(sidebarListLink(/Grace secrets/));
    expect(await screen.findByRole('heading', { name: 'Grace secrets' })).toBeInTheDocument();
    expect(screen.getByText('Grace secret item')).toBeInTheDocument();
    expect(screen.queryByText('Ada item')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe(`/lists/${graceList.id}`);
    const graceListReads = fake.dataCalls.filter((call) => call.table === 'lists');
    expect(graceListReads.length).toBeGreaterThan(0);
    expect(graceListReads.every((call) => call.action === 'select')).toBe(true);
    expect(window.location.pathname).not.toContain(adaList.id);
  });

  it('lets a first-time visitor sign up and finish the core loop without instructions', async () => {
    const user = userEvent.setup();
    renderAt('/signup');

    expect(
      await screen.findByRole('heading', { name: 'Create your Tidy account' }),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Email'), 'new.user@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough');
    await user.type(screen.getByLabelText('Confirm password'), 'longenough');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByRole('heading', { name: 'A clear head starts with a short list.' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('No lists yet')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How Tidy works' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('New list'), 'Groceries');
    await user.click(screen.getByRole('button', { name: 'Create list' }));
    expect(await screen.findByRole('heading', { name: 'Groceries' })).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'Add an item' }), 'Milk{Enter}');
    expect(await screen.findByText('Milk')).toBeInTheDocument();
    expect(within(sidebarListLink(/Groceries/)).getByLabelText('1 open item')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Mark “Milk” as done' }));
    expect(await screen.findByText('All done here. Nicely cleared.')).toBeInTheDocument();
    expect(within(sidebarListLink(/Groceries/)).getByLabelText('0 open items')).toBeInTheDocument();
    expect(fake.items[0].done).toBe(true);
  });
});
