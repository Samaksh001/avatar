import { readFile } from 'node:fs/promises';
import initReaderWasm, { readMetadata, readParquet } from '../node_modules/@addmaple/parquet-lite/dist/wasm-reader/parquet_lite_reader.js';
import initWriterWasm, { writeParquet } from '../node_modules/@addmaple/parquet-lite/dist/wasm-writer/parquet_lite_writer.js';
import { createHistoricalParquetCodec } from './parquetCodec.mjs';

const readerWasm = new URL('../node_modules/@addmaple/parquet-lite/dist/wasm-reader/parquet_lite_reader_bg.wasm', import.meta.url);
const writerWasm = new URL('../node_modules/@addmaple/parquet-lite/dist/wasm-writer/parquet_lite_writer_bg.wasm', import.meta.url);
let codecPromise;

export async function createNodeHistoricalParquetCodec() {
  if (!codecPromise) {
    codecPromise = Promise.all([readFile(writerWasm), readFile(readerWasm)])
      .then(async ([writerBytes, readerBytes]) => {
        await Promise.all([
          initWriterWasm({ module_or_path: writerBytes }),
          initReaderWasm({ module_or_path: readerBytes }),
        ]);
        return createHistoricalParquetCodec({ writeParquet, readParquet, readMetadata });
      });
  }
  return codecPromise;
}
