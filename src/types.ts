export type Share = {
  user_id: string;
  email: string;
  created_at: string;
};

export type Item = {
  id: string;
  list_id: string;
  text: string;
  done: boolean;
  due_date: string | null;
  position: number;
  created_at: string;
};

export type List = {
  id: string;
  name: string;
  created_at: string;
  /** The owning user's id (lists.user_id). */
  user_id: string;
  shares: Share[];
  items: Item[];
};

export type RawShare = {
  user_id: string;
  email: string;
  created_at: string;
};

export type RawItem = Omit<Item, 'list_id' | 'due_date' | 'position'> & {
  list_id?: string;
  due_date?: string | null;
  position?: number;
};

export type RawList = {
  id: string;
  name: string;
  created_at: string;
  user_id: string;
  items?: RawItem[] | null;
  list_shares?: RawShare[] | null;
};

export type ListFilter = 'all' | 'open' | 'done';
