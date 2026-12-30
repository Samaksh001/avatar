import { workerData, parentPort } from 'node:worker_threads';
import { copyWithoutRaw } from './slimBooksCore.mjs';

const { sourcePath, destPath } = workerData;
const result = copyWithoutRaw(sourcePath, destPath);
parentPort.postMessage(result);
