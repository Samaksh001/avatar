import type { AppUser, Permissions } from '../types/iam';

type Who = AppUser | null | undefined;
const seller = (user: Who) => !!user && ['Admin', 'Salesman', 'Senior Salesman'].includes(user.role);
/** The same rule as the page itself (/m/order and /m/visits in MobileApp), so no button leads to a refusal. */
export const canOpenOrder = (user: Who, permissions: Permissions | null | undefined): boolean => seller(user) || (!!user && !!permissions?.createOrders);
export const canOpenVisits = (user: Who): boolean => seller(user);
