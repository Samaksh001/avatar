import type { DataSourceAdapter } from './types';

export class SqliteAdapter implements DataSourceAdapter {
  readonly id = 'sqlite';
  readonly label = 'Direct SQLite (placeholder)';
  async get<T>(): Promise<T> { throw new Error('SqliteAdapter is a placeholder and not yet implemented.'); }
  async post<T>(): Promise<T> { throw new Error('SqliteAdapter is a placeholder and not yet implemented.'); }
}
