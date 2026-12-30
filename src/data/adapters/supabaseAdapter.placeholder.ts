import type { DataSourceAdapter } from './types';

export class SupabaseAdapter implements DataSourceAdapter {
  readonly id = 'supabase';
  readonly label = 'Supabase Cloud (placeholder)';
  async get<T>(): Promise<T> { throw new Error('SupabaseAdapter is a placeholder and not yet implemented.'); }
  async post<T>(): Promise<T> { throw new Error('SupabaseAdapter is a placeholder and not yet implemented.'); }
}
