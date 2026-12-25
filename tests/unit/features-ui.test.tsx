import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { cleanup } from '@testing-library/react';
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
import { toIsoDate } from '../../src/lib/dates';

const ADA = 'ada@example.com';
const GRACE = 'grace@example.com';
const BOB = 'bob@example.com';
const PASSWORD = 'correct-horse';
const NETWORK_MESSAGE =
  'We couldn’t reach the server. Check your connection and try again.';
const FORBIDDEN_COPY =
  /supabase|mailer|autoconfirm|confirm email|confirmation email|project settings|provider settings|\bprovider\b|turn off|disable confirmation/i;

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  return render(<App />);
}

function region(name: 'To do' | 'Done') {
  return screen.getByRole('region', { name });
}

function queryRegion(name: 'To do' | 'Done') {
  return screen.queryByRole('region', { name });
}

function itemTextsIn(container: HTMLElement) {
  return within(container)
    .queryAllByRole('listitem')
    .map((item) => item.querySelector('.item-text')?.textContent ?? '');
}

function rowFor(text: string) {
  const row = screen.getByText(text, { selector: '.item-text' }).closest('li');
  if (!row) throw new Error(`No row found for ${text}`);
  return row;
}

function filterGroup() {
  return screen.getByRole('group', { name: 'Filter items' });
}

function filterButton(label: 'All' | 'To do' | 'Done') {
  return within(filterGroup()).getByRole('button', {
    name: new RegExp(`^${label}`),
  });
}

function shiftDate(days: number): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
}

function shortDate(date: Date): string {
  const now = new Date();
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

function seedWorld() {
  const ada = fake.seedUser(ADA, PASSWORD);
  const grace = fake.seedUser(GRACE, 'grace-password');
  const bob = fake.seedUser(BOB, 'bob-password');
  return { ada, grace, bob };
}

describe('due dates', () => {
  beforeEach(() => {
    fake.reset();
    document.title = 'Tidy';
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('labels today, tomorrow, overdue and completed due dates in local time', async () => {
    const { ada } = seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    const today = shiftDate(0);
    const tomorrow = shiftDate(1);
    const yesterday = shiftDate(-1);
    fake.seedItem(ADA, list.id, 'Pay rent', false, toIsoDate(today));
    fake.seedItem(ADA, list.id, 'Call bank', false, toIsoDate(tomorrow));
    fake.seedItem(ADA, list.id, 'Post letter', false, toIsoDate(yesterday));
    fake.seedItem(ADA, list.id, 'Done thing', true, toIsoDate(yesterday));
    fake.setSessionFor(ADA);

    renderAt(`/lists/${list.id}`);
    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    expect(ada.id).toBeTruthy();

    const todayChip = rowFor('Pay rent').querySelector('.due-chip');
    expect(todayChip).toHaveTextContent('Due today');
    expect(todayChip).toHaveClass('due-chip-today');
    expect(todayChip).not.toHaveClass('due-chip-overdue');

    const tomorrowChip = rowFor('Call bank').querySelector('.due-chip');
    expect(tomorrowChip).toHaveTextContent('Due tomorrow');
    expect(tomorrowChip).toHaveClass('due-chip-soon');

    const overdueRow = screen
      .getByText('Post letter', { selector: '.item-text' })
      .closest('li') as HTMLElement;
    const overdueChip = overdueRow.querySelector('.due-chip');
    expect(overdueChip).toHaveTextContent(`Overdue · ${shortDate(yesterday)}`);
    expect(overdueChip).toHaveClass('due-chip-overdue');

    // Completed items keep a quiet date label and are never marked overdue.
    const doneRow = screen
      .getByText('Done thing', { selector: '.item-text' })
      .closest('li') as HTMLElement;
    const doneChip = doneRow.querySelector('.due-chip');
    expect(doneChip).toHaveTextContent(shortDate(yesterday));
    expect(doneChip).toHaveClass('due-chip-done');
    expect(doneChip?.textContent).not.toMatch(/Overdue|Due/);

    // Without a due date there is no chip at all.
    fake.seedUser('nodue@example.com', PASSWORD);
    expect(within(region('To do')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('adds, edits, clears and completes due dates through the item forms', async () => {
    seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    fake.seedItem(ADA, list.id, 'Old thing', false, toIsoDate(shiftDate(-1)));
    fake.setSessionFor(ADA);
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    const today = shiftDate(0);
    const tomorrow = shiftDate(1);

    // Edit: move the due date to tomorrow, then remove it.
    await user.click(screen.getByRole('button', { name: 'Edit item: Old thing' }));
    const editDue = screen.getByLabelText('Edit due date');
    expect(editDue).toHaveValue(toIsoDate(shiftDate(-1)));
    fireEvent.change(editDue, { target: { value: toIsoDate(tomorrow) } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(rowFor('Old thing').querySelector('.due-chip')).toHaveTextContent(
        'Due tomorrow',
      ),
    );
    expect(fake.items.find((item) => item.text === 'Old thing')?.due_date).toBe(
      toIsoDate(tomorrow),
    );

    await user.click(screen.getByRole('button', { name: 'Edit item: Old thing' }));
    const editDueAgain = screen.getByLabelText('Edit due date');
    expect(editDueAgain).toHaveValue(toIsoDate(tomorrow));
    fireEvent.change(editDueAgain, { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(rowFor('Old thing').querySelector('.due-chip')).toBeNull(),
    );
    expect(fake.items.find((item) => item.text === 'Old thing')?.due_date).toBeNull();

    // Add with a due date.
    const addText = screen.getByRole('textbox', { name: 'Add an item' });
    const addDue = screen.getByLabelText('Due date (optional)');
    await user.type(addText, 'Book taxi');
    fireEvent.change(addDue, { target: { value: toIsoDate(today) } });
    await user.click(screen.getByRole('button', { name: 'Add item' }));

    expect(await screen.findByText('Book taxi')).toBeInTheDocument();
    expect(addText).toHaveValue('');
    expect(addDue).toHaveValue('');
    expect(fake.items.find((item) => item.text === 'Book taxi')?.due_date).toBe(
      toIsoDate(today),
    );
    expect(rowFor('Book taxi').querySelector('.due-chip')).toHaveTextContent(
      'Due today',
    );

    // Tick it off: the chip switches to the completed style and stays visible.
    await user.click(screen.getByRole('checkbox', { name: 'Mark “Book taxi” as done' }));
    await waitFor(() => expect(queryRegion('Done')).toBeInTheDocument());
    const doneRow = within(region('Done'))
      .getByText('Book taxi', { selector: '.item-text' })
      .closest('li') as HTMLElement;
    const doneChip = doneRow.querySelector('.due-chip');
    expect(doneChip).toHaveTextContent(shortDate(today));
    expect(doneChip).toHaveClass('due-chip-done');
    expect(doneChip?.textContent).not.toContain('Due today');
  });
});

describe('filters and clearing completed items', () => {
  beforeEach(() => {
    fake.reset();
    document.title = 'Tidy';
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('filters by All / To do / Done with counts and keeps the filter state in sync', async () => {
    seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    fake.seedItem(ADA, list.id, 'Open A');
    fake.seedItem(ADA, list.id, 'Open B');
    fake.seedItem(ADA, list.id, 'Done C', true);
    fake.seedItem(ADA, list.id, 'Done D', true);
    fake.setSessionFor(ADA);
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    await screen.findByRole('heading', { name: 'Weekend' });
    expect(filterButton('All')).toHaveTextContent('All4');
    expect(filterButton('To do')).toHaveTextContent('To do2');
    expect(filterButton('Done')).toHaveTextContent('Done2');
    expect(filterButton('All')).toHaveAttribute('aria-pressed', 'true');
    expect(filterButton('To do')).toHaveAttribute('aria-pressed', 'false');

    await user.click(filterButton('To do'));
    expect(filterButton('To do')).toHaveAttribute('aria-pressed', 'true');
    expect(itemTextsIn(region('To do'))).toEqual(['Open A', 'Open B']);
    expect(queryRegion('Done')).not.toBeInTheDocument();

    await user.click(filterButton('Done'));
    expect(filterButton('Done')).toHaveAttribute('aria-pressed', 'true');
    expect(queryRegion('To do')).not.toBeInTheDocument();
    expect(itemTextsIn(region('Done'))).toEqual(['Done C', 'Done D']);

    await user.click(filterButton('All'));
    expect(itemTextsIn(region('To do'))).toEqual(['Open A', 'Open B']);
    expect(itemTextsIn(region('Done'))).toEqual(['Done C', 'Done D']);

    // Nothing was deleted by filtering.
    expect(fake.items).toHaveLength(4);
  });

  it('shows a helpful empty state on the Done filter and links back to all items', async () => {
    seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    fake.seedItem(ADA, list.id, 'Open A');
    fake.setSessionFor(ADA);
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    await screen.findByRole('heading', { name: 'Weekend' });
    await user.click(filterButton('Done'));

    expect(screen.getByRole('heading', { name: 'Nothing done yet' })).toBeInTheDocument();
    expect(screen.getByText('Tick something off and it’ll move here.')).toBeInTheDocument();
    expect(queryRegion('To do')).not.toBeInTheDocument();
    expect(queryRegion('Done')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear completed' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show all items' }));
    expect(filterButton('All')).toHaveAttribute('aria-pressed', 'true');
    expect(itemTextsIn(region('To do'))).toEqual(['Open A']);
    expect(screen.queryByText('Nothing done yet')).not.toBeInTheDocument();
  });

  it('clears completed items only after confirmation, reports the count, and resets the Done filter', async () => {
    seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    fake.seedItem(ADA, list.id, 'Open A');
    fake.seedItem(ADA, list.id, 'Open B');
    fake.seedItem(ADA, list.id, 'Done C', true);
    fake.seedItem(ADA, list.id, 'Done D', true);
    fake.setSessionFor(ADA);
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    await screen.findByRole('heading', { name: 'Weekend' });
    await user.click(filterButton('Done'));

    // Cancel keeps everything.
    await user.click(screen.getByRole('button', { name: 'Clear completed' }));
    const dialog = await screen.findByRole('dialog', { name: 'Clear completed items?' });
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveTextContent('2 completed items');
    expect(dialog).toHaveTextContent('from “Weekend”');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(dialog).not.toHaveAttribute('open');
    expect(fake.items).toHaveLength(4);

    // Confirm removes only the done items, shows a toast, and shows everything again.
    await user.click(screen.getByRole('button', { name: 'Clear completed' }));
    const reopened = await screen.findByRole('dialog', {
      name: 'Clear completed items?',
    });
    await user.click(within(reopened).getByRole('button', { name: 'Clear completed' }));

    expect(await screen.findByText('Cleared 2 completed items.')).toBeInTheDocument();
    await waitFor(() => expect(reopened).not.toHaveAttribute('open'));
    expect(filterButton('All')).toHaveAttribute('aria-pressed', 'true');
    expect(itemTextsIn(region('To do'))).toEqual(['Open A', 'Open B']);
    expect(queryRegion('Done')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear completed' })).not.toBeInTheDocument();
    expect(fake.items.map((item) => item.text)).toEqual(['Open A', 'Open B']);
  });

  it('keeps completed items and reports the error when clearing fails', async () => {
    seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    fake.seedItem(ADA, list.id, 'Open A');
    fake.seedItem(ADA, list.id, 'Done C', true);
    fake.setSessionFor(ADA);
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    await screen.findByRole('heading', { name: 'Weekend' });
    fake.queueDataThrow('delete', new TypeError('Failed to fetch'));

    await user.click(screen.getByRole('button', { name: 'Clear completed' }));
    const dialog = await screen.findByRole('dialog', { name: 'Clear completed items?' });
    await user.click(within(dialog).getByRole('button', { name: 'Clear completed' }));

    expect(await screen.findByText(NETWORK_MESSAGE)).toBeInTheDocument();
    await waitFor(() => expect(dialog).not.toHaveAttribute('open'));
    expect(itemTextsIn(region('To do'))).toEqual(['Open A']);
    expect(itemTextsIn(region('Done'))).toEqual(['Done C']);
    expect(fake.items).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Clear completed' })).toBeEnabled();
  });
});

describe('manual reordering', () => {
  beforeEach(() => {
    fake.reset();
    document.title = 'Tidy';
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  function seedOrderedList() {
    seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    const a = fake.seedItem(ADA, list.id, 'A');
    const b = fake.seedItem(ADA, list.id, 'B');
    const c = fake.seedItem(ADA, list.id, 'C');
    const d = fake.seedItem(ADA, list.id, 'D', true);
    fake.setSessionFor(ADA);
    return { list, a, b, c, d };
  }

  function positions() {
    return Object.fromEntries(fake.items.map((item) => [item.text, item.position]));
  }

  it('moves open items with the accessible up/down buttons and persists a complete order', async () => {
    const { list, a, b, c, d } = seedOrderedList();
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    await screen.findByRole('heading', { name: 'Weekend' });
    expect(positions()).toEqual({ A: 1000, B: 2000, C: 3000, D: 4000 });
    expect(screen.getByRole('button', { name: 'Move “A” up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move “C” down' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move “A” down' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Move “A” down' }));

    expect(await screen.findByText('A moved to position 2 of 3.')).toBeInTheDocument();
    await waitFor(() =>
      expect(itemTextsIn(region('To do'))).toEqual(['B', 'A', 'C']),
    );
    expect(itemTextsIn(region('Done'))).toEqual(['D']);
    expect(positions()).toEqual({ A: 2000, B: 1000, C: 3000, D: 4000 });
    const rpc = fake.rpcCalls.filter((call) => call.name === 'reorder_items').at(-1);
    expect(rpc?.args).toEqual({
      target_list_id: list.id,
      item_ids: [b.id, a.id, c.id, d.id],
    });
    expect(screen.getByRole('button', { name: 'Move “B” up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move “C” down' })).toBeDisabled();
    // The open count in the sidebar does not change.
    expect(
      within(screen.getByRole('complementary', { name: 'Your lists and account' })).getByLabelText(
        '3 open items',
      ),
    ).toBeInTheDocument();
  });

  it('rolls back optimistically when the reorder RPC fails, keeping the old order and positions', async () => {
    const { list } = seedOrderedList();
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);
    await screen.findByRole('heading', { name: 'Weekend' });

    fake.queueRpcError('reorder_items', { message: 'server rejected' });
    await user.click(screen.getByRole('button', { name: 'Move “B” up' }));

    expect(
      await screen.findByText('We couldn’t save the new order. Please try again.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(itemTextsIn(region('To do'))).toEqual(['A', 'B', 'C']),
    );
    expect(positions()).toEqual({ A: 1000, B: 2000, C: 3000, D: 4000 });
    expect(screen.getByRole('button', { name: 'Move “A” down' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Move “C” down' })).toBeDisabled();
    expect(screen.queryByText(/moved to position/)).not.toBeInTheDocument();
  });

  it('supports drag-and-drop reordering and cleans up drag state afterwards', async () => {
    const { list, a, b, c, d } = seedOrderedList();
    renderAt(`/lists/${list.id}`);
    await screen.findByRole('heading', { name: 'Weekend' });

    const rowA = rowFor('A');
    const rowC = rowFor('C');
    const handleA = rowA.querySelector('.drag-handle') as HTMLElement;
    expect(handleA).toBeTruthy();
    expect(handleA).toHaveAttribute('draggable', 'true');

    const dataTransfer = {
      effectAllowed: '',
      dropEffect: '',
      setData: vi.fn(),
      getData: vi.fn(),
    };

    fireEvent.dragStart(handleA, { dataTransfer });
    expect(rowA).toHaveClass('is-dragging');
    expect(dataTransfer.setData).toHaveBeenCalledWith('text/plain', a.id);

    fireEvent.dragOver(rowC, { dataTransfer });
    expect(rowC).toHaveClass('is-drop-target');

    fireEvent.drop(rowC, { dataTransfer });

    await waitFor(() =>
      expect(itemTextsIn(region('To do'))).toEqual(['B', 'C', 'A']),
    );
    expect(rowA).not.toHaveClass('is-dragging');
    expect(rowFor('C')).not.toHaveClass('is-drop-target');
    expect(positions()).toEqual({ A: 3000, B: 1000, C: 2000, D: 4000 });
    const rpc = fake.rpcCalls.filter((call) => call.name === 'reorder_items').at(-1);
    expect(rpc?.args).toEqual({
      target_list_id: list.id,
      item_ids: [b.id, c.id, a.id, d.id],
    });
  });

  it('hides drag handles until a list has more than one open item', async () => {
    seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    fake.seedItem(ADA, list.id, 'Only open');
    fake.seedItem(ADA, list.id, 'Already done', true);
    fake.setSessionFor(ADA);
    renderAt(`/lists/${list.id}`);

    await screen.findByRole('heading', { name: 'Weekend' });
    expect(document.querySelector('.drag-handle')).toBeNull();
    expect(screen.queryByRole('button', { name: /Move “/ })).not.toBeInTheDocument();
  });
});

describe('list sharing', () => {
  beforeEach(() => {
    fake.reset();
    document.title = 'Tidy';
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  function seedOwnerList() {
    const world = seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    fake.seedItem(ADA, list.id, 'Book the car');
    fake.setSessionFor(ADA);
    return { ...world, list };
  }

  it('validates invitations, explains every RPC result, and never mentions the provider', async () => {
    const { grace, list } = seedOwnerList();
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);
    await screen.findByRole('heading', { name: 'Weekend' });

    await user.click(screen.getByRole('button', { name: 'Share list' }));
    const dialog = await screen.findByRole('dialog', { name: /^Share “Weekend”$/ });
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveTextContent('People with access');
    expect(
      within(dialog).getByText('Not shared with anyone yet. Only you can see this list.'),
    ).toBeInTheDocument();

    const emailInput = within(dialog).getByLabelText('Invite by email');
    const submit = within(dialog).getByRole('button', { name: 'Share list' });

    // Client-side validation: nothing reaches the server.
    await user.click(submit);
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Enter your email address.',
    );
    await user.type(emailInput, 'not-an-email');
    await user.click(submit);
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Enter a valid email address.',
    );
    expect(fake.rpcCalls.filter((call) => call.name === 'share_list')).toHaveLength(0);

    // Unknown account.
    await user.clear(emailInput);
    await user.type(emailInput, 'nobody@example.com');
    await user.click(submit);
    expect(
      await within(dialog).findByText(
        'No Tidy account uses that email. Ask them to create an account first.',
      ),
    ).toBeInTheDocument();
    expect(fake.rpcCalls.filter((call) => call.name === 'share_list').at(-1)?.args).toEqual({
      target_list_id: list.id,
      invitee_email: 'nobody@example.com',
    });
    await waitFor(() => expect(emailInput).toHaveFocus());

    // Own address.
    await user.clear(emailInput);
    await user.type(emailInput, ADA);
    await user.click(submit);
    expect(await within(dialog).findByText('You already own this list.')).toBeInTheDocument();

    // RPC failures use safe generic copy.
    fake.queueRpcError('share_list', { message: 'boom' });
    await user.clear(emailInput);
    await user.type(emailInput, grace.email);
    await user.click(submit);
    expect(
      await within(dialog).findByText(
        'We couldn’t share that list right now. Please try again.',
      ),
    ).toBeInTheDocument();
    expect(fake.shares).toHaveLength(0);

    // Successful invite, with the email normalized.
    await user.clear(emailInput);
    await user.type(emailInput, '  Grace@Example.com ');
    await user.click(submit);

    expect(
      await within(dialog).findByText(
        'Shared with grace@example.com. They can now open this list.',
      ),
    ).toBeInTheDocument();
    expect(emailInput).toHaveValue('');
    expect(within(dialog).getByLabelText('Remove access for grace@example.com')).toBeEnabled();
    expect(fake.shares).toEqual([
      expect.objectContaining({ list_id: list.id, user_id: grace.id, email: GRACE }),
    ]);
    expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN_COPY);

    // Inviting the same person again is explained instead of duplicated.
    await user.type(emailInput, GRACE);
    await user.click(submit);
    expect(
      await within(dialog).findByText('That person already has access to this list.'),
    ).toBeInTheDocument();
    expect(fake.shares).toHaveLength(1);

    // Closing keeps the list updated with the new share count.
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(dialog).not.toHaveAttribute('open');
    expect(screen.getByText('Shared with 1 person')).toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: 'Share list' })).getByText('1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share list' })).toBeInTheDocument();
  });

  it('removes access, reports failures without losing the row, and allows sharing again', async () => {
    const { grace, list } = seedOwnerList();
    fake.seedShare(ADA, list.id, GRACE);
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);
    await screen.findByRole('heading', { name: 'Weekend' });

    await user.click(screen.getByRole('button', { name: 'Share list' }));
    const dialog = await screen.findByRole('dialog', { name: /^Share “Weekend”$/ });
    expect(within(dialog).getByText('grace@example.com')).toBeInTheDocument();

    // Failed removal keeps the collaborator listed and explains why.
    fake.queueRpcError('unshare_list', { message: 'nope' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove access for grace@example.com' }));
    expect(
      await within(dialog).findByText(
        'We couldn’t remove access right now. Please try again.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('grace@example.com')).toBeInTheDocument();
    expect(fake.shares).toHaveLength(1);
    expect(fake.rpcCalls.filter((call) => call.name === 'unshare_list').at(-1)?.args).toEqual({
      target_list_id: list.id,
      member_user_id: grace.id,
    });

    // Retrying works.
    await user.click(within(dialog).getByRole('button', { name: 'Remove access for grace@example.com' }));
    expect(
      await within(dialog).findByText('Removed access for grace@example.com.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText('grace@example.com', { selector: '.share-person-email' })).not.toBeInTheDocument();
    expect(
      within(dialog).getByText('Not shared with anyone yet. Only you can see this list.'),
    ).toBeInTheDocument();
    expect(fake.shares).toHaveLength(0);
    expect(
      within(dialog).queryByRole('button', { name: 'Remove access for grace@example.com' }),
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(/^Shared with \d+ person/)).not.toBeInTheDocument();
    expect(within(screen.getByRole('button', { name: 'Share list' })).queryByText('1')).toBeNull();

    // Sharing again after removal succeeds.
    await user.click(screen.getByRole('button', { name: 'Share list' }));
    const reopened = await screen.findByRole('dialog', { name: /^Share “Weekend”$/ });
    await user.type(within(reopened).getByLabelText('Invite by email'), GRACE);
    await user.click(within(reopened).getByRole('button', { name: 'Share list' }));
    expect(
      await within(reopened).findByText(
        'Shared with grace@example.com. They can now open this list.',
      ),
    ).toBeInTheDocument();
    expect(fake.shares).toHaveLength(1);
  });
});

describe('collaborator access', () => {
  beforeEach(() => {
    fake.reset();
    document.title = 'Tidy';
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('lets a collaborator work with items but hides owner-only list actions', async () => {
    const { ada, grace } = seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    const itemA = fake.seedItem(ADA, list.id, 'A');
    fake.seedItem(ADA, list.id, 'B');
    fake.seedShare(ADA, list.id, GRACE);
    fake.setSessionFor(GRACE);
    const user = userEvent.setup();
    renderAt(`/lists/${list.id}`);

    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    expect(screen.getByText('Shared list')).toBeInTheDocument();
    const meta = document.querySelector('.list-meta') as HTMLElement;
    expect(within(meta).getByText('Shared with you')).toBeInTheDocument();
    expect(
      screen.getByText(
        'You can add, tick, edit, reorder and delete items. Only the owner can rename, delete or share this list.',
      ),
    ).toBeInTheDocument();

    // Owner-only controls are absent for collaborators.
    expect(screen.queryByRole('button', { name: 'Share list' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rename' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /^Share/ })).not.toBeInTheDocument();
    const sidebar = screen.getByRole('complementary', { name: 'Your lists and account' });
    const sidebarLink = within(sidebar).getByRole('link', { name: /Weekend/ });
    expect(within(sidebarLink).getByText('Shared with you')).toBeInTheDocument();

    // Add an item.
    const addInput = screen.getByRole('textbox', { name: 'Add an item' });
    await user.type(addInput, 'Grace item');
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    expect(await screen.findByText('Grace item')).toBeInTheDocument();
    const added = fake.items.find((item) => item.text === 'Grace item');
    expect(added).toMatchObject({ list_id: list.id, user_id: grace.id, position: 3000 });

    // Reorder with the move buttons.
    await user.click(screen.getByRole('button', { name: 'Move “A” down' }));
    await waitFor(() => expect(itemTextsIn(region('To do'))).toEqual(['B', 'A', 'Grace item']));
    expect(fake.items.find((item) => item.id === itemA.id)?.position).toBe(2000);
    expect(fake.items.find((item) => item.text === 'B')?.position).toBe(1000);

    // Tick and edit items.
    await user.click(screen.getByRole('checkbox', { name: 'Mark “A” as done' }));
    await waitFor(() => expect(itemTextsIn(region('Done'))).toEqual(['A']));
    await user.click(screen.getByRole('button', { name: 'Edit item: B' }));
    await user.type(screen.getByLabelText('Edit item text'), ' edited');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('B edited')).toBeInTheDocument();
    expect(fake.items.find((item) => item.text === 'B edited')).toBeTruthy();

    // Clear completed and delete an item.
    await user.click(screen.getByRole('button', { name: 'Clear completed' }));
    const clearDialog = await screen.findByRole('dialog', {
      name: 'Clear completed items?',
    });
    await user.click(within(clearDialog).getByRole('button', { name: 'Clear completed' }));
    await waitFor(() => expect(queryRegion('Done')).not.toBeInTheDocument());
    expect(fake.items.some((item) => item.id === itemA.id)).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Delete item: Grace item' }));
    await waitFor(() => expect(screen.queryByText('Grace item')).not.toBeInTheDocument());
    expect(itemTextsIn(region('To do'))).toEqual(['B edited']);
    expect(fake.items.filter((item) => item.list_id === list.id)).toHaveLength(1);
    expect(ada.id).toBeTruthy();
  });

  it('keeps non-members out of a shared list and revokes access when the share is removed', async () => {
    const { grace } = seedWorld();
    const list = fake.seedList(ADA, 'Weekend');
    fake.seedItem(ADA, list.id, 'Private item');
    fake.seedShare(ADA, list.id, GRACE);

    // Bob is signed in but was never invited: the list URL reveals nothing.
    fake.setSessionFor(BOB);
    renderAt(`/lists/${list.id}`);
    expect(
      await screen.findByRole('heading', { name: 'We couldn’t find that list.' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Weekend')).not.toBeInTheDocument();
    expect(screen.queryByText('Private item')).not.toBeInTheDocument();
    expect(screen.getByText('No lists yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share list' })).not.toBeInTheDocument();
    cleanup();

    // Grace can open it while the share exists.
    fake.setSessionFor(GRACE);
    renderAt(`/lists/${list.id}`);
    expect(await screen.findByRole('heading', { name: 'Weekend' })).toBeInTheDocument();
    expect(screen.getByText('Private item')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share list' })).not.toBeInTheDocument();
    cleanup();

    // Once the owner removes the share, Grace loses access entirely.
    fake.shares = fake.shares.filter((share) => share.user_id !== grace.id);
    fake.setSessionFor(GRACE);
    renderAt(`/lists/${list.id}`);
    expect(
      await screen.findByRole('heading', { name: 'We couldn’t find that list.' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Weekend')).not.toBeInTheDocument();
    expect(screen.queryByText('Private item')).not.toBeInTheDocument();
    expect(screen.getByText('No lists yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share list' })).not.toBeInTheDocument();
  });
});
