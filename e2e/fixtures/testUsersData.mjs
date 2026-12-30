export const ALPHA_ONLY = {
  username: 'e2e_priority_b_alpha',
  password: 'E2E-Alpha-Only-Pass-2026!x',
  name: 'E2E Alpha Admin',
  role: 'Admin',
  firmAccess: ['Alpha Electricals Testing'],
  expectedDefaultFirmOption: 'All Firms (Combined)',
};

export const BETA_ONLY = {
  username: 'e2e_priority_b_beta',
  password: 'E2E-Beta-Only-Pass-2026!x',
  name: 'E2E BETA Admin',
  role: 'Admin',
  firmAccess: ['Beta Pipes Testing'],
  expectedDefaultFirmOption: 'All Firms (Combined)',
};

export const BOTH_FIRMS = {
  username: 'e2e_priority_b_both',
  password: 'E2E-Both-Firms-Pass-2026!x',
  name: 'E2E Both-Firms Admin',
  role: 'Admin',
  firmAccess: ['Alpha Electricals Testing', 'Beta Pipes Testing'],
  expectedDefaultFirmOption: 'All Firms (Combined)',
};

export const ALPHA_RESTRICTED_SALESMAN = {
  username: 'e2e_priority_c_alpha_salesman',
  password: 'E2E-Alpha-Salesman-Pass-2026!x',
  name: 'E2E Alpha Salesman',
  role: 'Salesman',
  firmAccess: ['Alpha Electricals Testing'],
  expectedDefaultFirmOption: 'All Firms (Combined)',
};

export const ALPHA_ACCOUNTANT = {
  username: 'e2e_priority_c_alpha_accountant',
  password: 'E2e-gyF0c6qdRg52-9x',
  name: 'E2E Alpha Accountant',
  role: 'Accountant',
  firmAccess: ['Alpha Electricals Testing'],
  expectedDefaultFirmOption: 'All Firms (Combined)',
};

export const ALPHA_DISPATCHER = {
  username: 'e2e_priority_c_alpha_dispatcher',
  password: 'E2e-w-0WpEOtbzJ4-9x',
  name: 'E2E Alpha Dispatcher',
  role: 'Dispatcher',
  firmAccess: ['Alpha Electricals Testing'],
  expectedDefaultFirmOption: 'All Firms (Combined)',
};

export const ALL_TEST_USERS = [ALPHA_ONLY, BETA_ONLY, BOTH_FIRMS, ALPHA_RESTRICTED_SALESMAN, ALPHA_ACCOUNTANT, ALPHA_DISPATCHER];
