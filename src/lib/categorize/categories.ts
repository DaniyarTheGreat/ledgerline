export interface Category {
  id: string;
  name: string;
}

/** The starting set. Editing categories comes with budgets in a later milestone. */
export const CATEGORIES: Category[] = [
  { id: 'groceries', name: 'Groceries' },
  { id: 'dining', name: 'Dining' },
  { id: 'transport', name: 'Transport' },
  { id: 'shopping', name: 'Shopping' },
  { id: 'bills', name: 'Bills & utilities' },
  { id: 'subscriptions', name: 'Subscriptions' },
  { id: 'entertainment', name: 'Entertainment' },
  { id: 'health', name: 'Health' },
  { id: 'home', name: 'Home' },
  { id: 'travel', name: 'Travel' },
  { id: 'personal', name: 'Personal care' },
  { id: 'education', name: 'Education' },
  { id: 'gifts', name: 'Gifts & giving' },
  { id: 'fees', name: 'Fees' },
  { id: 'other', name: 'Other' },
];

const byId = new Map(CATEGORIES.map((c) => [c.id, c.name]));
export const categoryName = (id: string | null | undefined) => (id && byId.get(id)) || 'Uncategorized';
export const isCategory = (id: string) => byId.has(id);
