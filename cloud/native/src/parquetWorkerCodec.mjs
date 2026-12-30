import initReaderWasm, { readMetadata, readParquet } from '../node_modules/@addmaple/parquet-lite/dist/wasm-reader/parquet_lite_reader.js';
import initWriterWasm, { writeParquet } from '../node_modules/@addmaple/parquet-lite/dist/wasm-writer/parquet_lite_writer.js';
import readerModule from '../node_modules/@addmaple/parquet-lite/dist/wasm-reader/parquet_lite_reader_bg.wasm';
import writerModule from '../node_modules/@addmaple/parquet-lite/dist/wasm-writer/parquet_lite_writer_bg.wasm';
import { createHistoricalParquetCodec } from './parquetCodec.mjs';

let codecPromise;

export function createWorkerHistoricalParquetCodec() {
  if (!codecPromise) {
    codecPromise = Promise.all([
      initWriterWasm({ module_or_path: writerModule }),
      initReaderWasm({ module_or_path: readerModule }),
    ]).then(() => createHistoricalParquetCodec({ writeParquet, readParquet, readMetadata }));
  }
  return codecPromise;
}
