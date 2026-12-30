import type { DataSourceAdapter } from './types';

import { LocalFolderAdapter } from './localFolderAdapter';

export class LocalJsonAdapter implements DataSourceAdapter {
  readonly id = 'local-json';
  readonly label = 'Local JSON Exports';
  private inner = new LocalFolderAdapter();
  get<T>(path: string, params?: Record<string, any>) { return this.inner.get<T>(path, params); }
  post<T>(path: string, body: any) { return this.inner.post<T>(path, body); }
}
