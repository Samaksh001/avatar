import { useCloudAuth } from '../app/useCloudAuth';

export function cloudCsrfHeader(): Record<string, string> {
  const csrf = useCloudAuth.getState().csrfToken;
  return csrf ? { 'x-avatar-csrf': csrf } : {};
}
