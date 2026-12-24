export type Item = {
  id: string;
  list_id: string;
  text: string;
  done: boolean;
  created_at: string;
};

export type List = {
  id: string;
  name: string;
  created_at: string;
  items: Item[];
};

export type RawItem = Omit<Item, 'list_id'> & { list_id?: string };

export type RawList = {
  id: string;
  name: string;
  created_at: string;
  items?: RawItem[] | null;
};
