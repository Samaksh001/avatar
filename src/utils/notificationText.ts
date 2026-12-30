import type { NotificationRow } from '../types/iam';
import { indiaDateLabel } from './indiaDate';
import { companyTag } from '../../server/lib/companyFamily.mjs';

export const firmTag = companyTag;

export function repeatText(n: Pick<NotificationRow, 'repeats' | 'firstAt'>): string {
  const times = Number(n.repeats) || 1;
  if (times < 2) return '';
  const since = n.firstAt ? indiaDateLabel(n.firstAt) : '';
  return `${times} times${since ? ` since ${since}` : ''}`;
}

export const OLDER_NOTE = 'Alerts older than 30 days and muted kinds are under "Show muted and older".';
