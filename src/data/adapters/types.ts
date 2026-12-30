export interface DataSourceAdapter {
  readonly id: string;
  readonly label: string;
  get<T = any>(path: string, params?: Record<string, any>): Promise<T>;
  post<T = any>(path: string, body: any): Promise<T>;
}
