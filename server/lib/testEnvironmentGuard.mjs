import fs from 'fs';
import path from 'path';
import { DATA_ROOT } from '../appPaths.mjs';

const LIVE_PATH_DENYLIST = [
  path.resolve('data'),
  path.resolve(process.cwd(), 'data'),
  path.resolve(process.env.ProgramData || 'C:\\ProgramData', 'Avatar BI', 'data'),
];

const MARKER_FILENAME = '.avatar-test-root-marker.json';

export function assertTestEnvironment() {
  const resolved = path.resolve(DATA_ROOT);

  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      `REFUSING TO RUN: NODE_ENV must be "test" for write-capable tests (got ${JSON.stringify(process.env.NODE_ENV)}).`
    );
  }

  const testRootEnv = process.env.AVATAR_TEST_DATA_ROOT;
  if (!testRootEnv) {
    throw new Error(
      'REFUSING TO RUN: AVATAR_TEST_DATA_ROOT is not set. Run scripts/create-test-data-root.mjs and export ' +
      'both AVATAR_TEST_DATA_ROOT and AVATAR_DATA_ROOT to its path before running write tests.'
    );
  }

  const resolvedTestRoot = path.resolve(testRootEnv);
  if (resolved.toLowerCase() !== resolvedTestRoot.toLowerCase()) {
    throw new Error(
      `REFUSING TO RUN: DATA_ROOT (${resolved}) does not match AVATAR_TEST_DATA_ROOT (${resolvedTestRoot}). ` +
      `AVATAR_DATA_ROOT must be set to the SAME path as AVATAR_TEST_DATA_ROOT.`
    );
  }

  const isDenylisted = LIVE_PATH_DENYLIST.some((p) => resolvedTestRoot.toLowerCase() === p.toLowerCase());
  if (isDenylisted) {
    throw new Error(`REFUSING TO RUN: AVATAR_TEST_DATA_ROOT (${resolvedTestRoot}) is itself a denylisted production path.`);
  }

  const markerPath = path.join(resolvedTestRoot, MARKER_FILENAME);
  if (!fs.existsSync(markerPath)) {
    throw new Error(
      `REFUSING TO RUN: no test-root marker file found at ${markerPath}. ` +
      `This directory was not provisioned by scripts/create-test-data-root.mjs -- refusing to treat an ` +
      `arbitrary directory as a safe write target.`
    );
  }
}

export function isIsolatedTestEnvironment() {
  return !!process.env.AVATAR_TEST_DATA_ROOT;
}
