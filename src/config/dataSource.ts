import type { DataSourceAdapter } from '../data/adapters/types';
import { LocalFolderAdapter } from '../data/adapters/localFolderAdapter';
import { LocalJsonAdapter } from '../data/adapters/localJsonAdapter';
import { MockAdapter } from '../data/adapters/mockAdapter';

export const adapters = {
  localFolder: new LocalFolderAdapter(),
  localJson: new LocalJsonAdapter(),
  mock: new MockAdapter(),
};

export type AdapterId = keyof typeof adapters;

let active: DataSourceAdapter = adapters.localFolder;

export function setActiveAdapter(id: AdapterId) { active = adapters[id]; }
export function getAdapter(): DataSourceAdapter { return active; }
export function isMock(): boolean { return active.id === 'mock'; }

export const DEFAULT_DATA_PATH = './data/companies';
