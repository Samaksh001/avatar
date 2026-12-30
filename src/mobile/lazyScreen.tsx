import React from 'react';
import { lazyRetry } from '../app/lazyRetry';
import { Skeleton } from './ui';

export function lazyScreen(load: () => Promise<{ default: React.ComponentType<any> }>): React.FC {
  const Screen = lazyRetry(load);
  return function LazyScreen() {
    return <React.Suspense fallback={<div className="p-4"><Skeleton rows={6} /></div>}><Screen /></React.Suspense>;
  };
}
