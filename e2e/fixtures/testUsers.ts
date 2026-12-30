import { ALPHA_ONLY as _ALPHA_ONLY, BETA_ONLY as _BETA_ONLY, BOTH_FIRMS as _BOTH_FIRMS, ALPHA_RESTRICTED_SALESMAN as _ALPHA_RESTRICTED_SALESMAN, ALPHA_ACCOUNTANT as _ALPHA_ACCOUNTANT, ALPHA_DISPATCHER as _ALPHA_DISPATCHER, ALL_TEST_USERS as _ALL_TEST_USERS } from './testUsersData.mjs';

export interface TestUser {
  username: string;
  password: string;
  name: string;
  role: 'Admin' | 'Salesman' | 'Accountant' | 'Dispatcher';
  firmAccess: string[];
  expectedDefaultFirmOption: string;
}

export const ALPHA_ONLY = _ALPHA_ONLY as TestUser;
export const BETA_ONLY = _BETA_ONLY as TestUser;
export const BOTH_FIRMS = _BOTH_FIRMS as TestUser;
export const ALPHA_RESTRICTED_SALESMAN = _ALPHA_RESTRICTED_SALESMAN as TestUser;
export const ALPHA_ACCOUNTANT = _ALPHA_ACCOUNTANT as TestUser;
export const ALPHA_DISPATCHER = _ALPHA_DISPATCHER as TestUser;
export const ALL_TEST_USERS = _ALL_TEST_USERS as TestUser[];
