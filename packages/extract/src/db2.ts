import { Db2FormatError } from "./errors.ts";

export interface Db2Row {
  id: number;
  values: (number | string)[];
}

interface Column {
  offsetBits: number;
  sizeBits: number;
  type: number;
  palletOffset: number;
}

const ID_LIST_FLAG = 0x4;
const OFFSET_MAP_FLAG = 0x1;
const SECTION_HEADER_BYTES = 40;
const COLUMN_INFO_BYTES = 24;
const STORAGE_NONE = 0;
const STORAGE_BITPACKED = 1;
const STORAGE_PALLET = 3;
const STORAGE_SIGNED = 5;

function readBits(data: Buffer, start: number, bitOffset: number, bits: number): bigint {
  let value = 0n;
  for (let done = 0; done < bits; done += 1) {
    const bit = bitOffset + done;
    if (((data[start + (bit >> 3)] ?? 0) >> (bit & 7)) & 1) {
      value |= 1n << BigInt(done);
    }
  }
  return value;
}

function readString(data: Buffer, start: number): string {
  return data.toString("utf8", start, data.indexOf(0, start));
}

/**
 * Reads a WDC5 table into rows. Columns listed in `stringColumns` are
 * returned as strings, the others as numbers. Sections encrypted with a key
 * are skipped. A table without an ID list takes each row's ID from the
 * column the header names as its ID column. Relationship maps are not read,
 * and tables that use an offset map are not supported.
 */
export function readDb2(data: Buffer, stringColumns: readonly number[]): Db2Row[] {
  if (data.toString("latin1", 0, 4) !== "WDC5") {
    throw new Db2FormatError("Not a WDC5 table");
  }
  const totalRecords = data.readUInt32LE(136);
  const columnCount = data.readUInt32LE(140);
  const recordSize = data.readUInt32LE(144);
  const flags = data.readUInt16LE(172);
  const idIndex = data.readUInt16LE(174);
  const storageBytes = data.readUInt32LE(188);
  const sectionCount = data.readUInt32LE(200);
  if ((flags & OFFSET_MAP_FLAG) !== 0) {
    throw new Db2FormatError("Only tables with fixed-size records are supported");
  }
  const hasIdList = (flags & ID_LIST_FLAG) !== 0;

  const sectionsAt = 204;
  const storageAt = sectionsAt + sectionCount * SECTION_HEADER_BYTES + columnCount * 4;
  const palletAt = storageAt + storageBytes;
  const columns: Column[] = [];
  let palletOffset = 0;
  for (let index = 0; index < columnCount; index += 1) {
    const at = storageAt + index * COLUMN_INFO_BYTES;
    const type = data.readUInt32LE(at + 8);
    if (![STORAGE_NONE, STORAGE_BITPACKED, STORAGE_PALLET, STORAGE_SIGNED].includes(type)) {
      throw new Db2FormatError(`Column ${index} uses storage type ${type}, which is not supported`);
    }
    columns.push({
      offsetBits: data.readUInt16LE(at),
      sizeBits: data.readUInt16LE(at + 2),
      type,
      palletOffset,
    });
    if (type === STORAGE_PALLET) {
      palletOffset += data.readUInt32LE(at + 4);
    }
  }

  const rows: Db2Row[] = [];
  let firstRecord = 0;
  for (let section = 0; section < sectionCount; section += 1) {
    const at = sectionsAt + section * SECTION_HEADER_BYTES;
    const encrypted = data.readBigUInt64LE(at) !== 0n;
    const fileOffset = data.readUInt32LE(at + 8);
    const recordCount = data.readUInt32LE(at + 12);
    const stringBytes = data.readUInt32LE(at + 16);
    const idBytes = data.readUInt32LE(at + 24);
    const copyCount = data.readUInt32LE(at + 36);
    const recordsEnd = fileOffset + recordCount * recordSize;
    const idsAt = recordsEnd + stringBytes;
    const copiesAt = idsAt + idBytes;
    const sectionStart = firstRecord;
    firstRecord += recordCount;
    if (encrypted) {
      continue;
    }

    const sectionRows = new Map<number, Db2Row>();
    for (let index = 0; index < recordCount; index += 1) {
      const recordAt = fileOffset + index * recordSize;
      const values = columns.map((column, columnIndex): number | string => {
        const raw = readBits(data, recordAt, column.offsetBits, column.sizeBits);
        if (stringColumns.includes(columnIndex)) {
          const relative =
            Number(raw) + index * recordSize + (column.offsetBits >> 3) - (totalRecords - sectionStart) * recordSize;
          return readString(data, recordsEnd + relative);
        }
        if (column.type === STORAGE_PALLET) {
          return data.readUInt32LE(palletAt + column.palletOffset + Number(raw) * 4);
        }
        if (column.type === STORAGE_SIGNED) {
          return Number(BigInt.asIntN(column.sizeBits, raw));
        }
        return Number(raw);
      });
      const id = hasIdList ? data.readUInt32LE(idsAt + index * 4) : Number(values[idIndex]);
      sectionRows.set(id, { id, values });
    }
    for (let index = 0; index < copyCount; index += 1) {
      const id = data.readUInt32LE(copiesAt + index * 8);
      const source = sectionRows.get(data.readUInt32LE(copiesAt + index * 8 + 4));
      if (source === undefined) {
        throw new Db2FormatError(`Copy row ${id} refers to a row that is not in its section`);
      }
      sectionRows.set(id, { id, values: source.values });
    }
    rows.push(...sectionRows.values());
  }
  return rows;
}
