
export interface SalesmanTopProduct {
  name: string;
  amount: number;
  qty: number;
  isAvatar: boolean;
}

export interface SalesmanNode {
  name: string;
  noSalesman?: boolean;
  childrenCount: number;
  descendantCount: number;
  hasChildren: boolean;
  totalSales: number;
  avatarSales: number;
  wholesaleSales: number;
  avatarPct: number;
  qty: number;
  voucherCount: number;
  retailerCount: number;
  productCount: number;
  topProducts: SalesmanTopProduct[];
}

export interface SalesmanRetailerNode {
  name: string;
  totalSales: number;
  avatarSales: number;
  wholesaleSales: number;
  avatarPct: number;
  qty: number;
  voucherCount: number;
  retailerCount: number;
  productCount: number;
  topProducts: SalesmanTopProduct[];
}

export interface SalesmanDistributionOverview {
  salesmen: SalesmanNode[];
  totals: {
    totalSales: number;
    avatarSales: number;
    wholesaleSales: number;
    avatarPct: number;
    retailerCount: number;
  };
}

export interface SalesmanDistributionNode {
  groupName: string;
  path: string;
  node: SalesmanNode;
  routes: SalesmanNode[];
  retailers: SalesmanRetailerNode[];
}
