export type HierarchyType = 'ledgerGroup' | 'stockGroup';

export interface HierarchyGroupNode {
  name: string;
  amount: number;
  qty: number;
  voucherCount: number;
  childrenCount: number;
  descendantCount: number;
  hasChildren: boolean;
}
export interface HierarchyLeafNode {
  name: string;
  amount: number;
  qty: number;
  voucherCount: number;
}
export interface HierarchyLevel {
  groupName: string | null;
  path: string;
  groups: HierarchyGroupNode[];
  leaves: HierarchyLeafNode[];
}
