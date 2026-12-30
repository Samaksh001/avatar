import React from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';

const SAME_ID = new Set(['cities', 'districts', 'summary', 'ledgers', 'products', 'avatar', 'wholesale', 'opportunity', 'rangeKeeper', 'suggestions', 'diagnostics', 'overrides', 'map']);

export default function GeoMarketPage() {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  return <Navigate to={`/geo-distribution?tab=${tab && SAME_ID.has(tab) ? tab : 'cities'}`} replace />;
}
