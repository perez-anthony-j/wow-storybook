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
const HEADER_BYTES = 204;
const HEADER_RECORD_COUNT = 136;
const HEADER_FIELD_COUNT = 140;
const HEADER_RECORD_SIZE = 144;
const HEADER_FLAGS = 172;
const HEADER_ID_INDEX = 174;
const HEADER_STORAGE_INFO_BYTES = 188;
const HEADER_SECTION_COUNT = 200;
const SECTION_HEADER_BYTES = 40;
const SECTION_FILE_OFFSET = 8;
const SECTION_RECORD_COUNT = 12;
const SECTION_STRING_TABLE_BYTES = 16;
const SECTION_ID_LIST_BYTES = 24;
const SECTION_COPY_COUNT = 36;
const FIELD_STRUCTURE_BYTES = 4;
const COLUMN_INFO_BYTES = 24;
const COLUMN_SIZE_BITS = 2;
const COLUMN_EXTRA_BYTES = 4;
const COLUMN_STORAGE_TYPE = 8;
const COPY_ENTRY_BYTES = 8;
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

interface Header {
  totalRecords: number;
  columnCount: number;
  recordSize: number;
  idIndex: number;
  hasIdList: boolean;
  storageBytes: number;
  sectionCount: number;
}

interface Section {
  encrypted: boolean;
  fileOffset: number;
  recordCount: number;
  stringBytes: number;
  idBytes: number;
  copyCount: number;
  firstRecord: number;
}

interface Layout {
  header: Header;
  columns: Column[];
  palletAt: number;
  stringColumns: readonly number[];
}

function readHeader(data: Buffer): Header {
  if (data.toString("latin1", 0, 4) !== "WDC5") {
    throw new Db2FormatError("Not a WDC5 table");
  }
  const flags = data.readUInt16LE(HEADER_FLAGS);
  if ((flags & OFFSET_MAP_FLAG) !== 0) {
    throw new Db2FormatError("Only tables with fixed-size records are supported");
  }
  return {
    totalRecords: data.readUInt32LE(HEADER_RECORD_COUNT),
    columnCount: data.readUInt32LE(HEADER_FIELD_COUNT),
    recordSize: data.readUInt32LE(HEADER_RECORD_SIZE),
    idIndex: data.readUInt16LE(HEADER_ID_INDEX),
    hasIdList: (flags & ID_LIST_FLAG) !== 0,
    storageBytes: data.readUInt32LE(HEADER_STORAGE_INFO_BYTES),
    sectionCount: data.readUInt32LE(HEADER_SECTION_COUNT),
  };
}

function readColumns(data: Buffer, storageAt: number, columnCount: number): Column[] {
  const columns: Column[] = [];
  let palletOffset = 0;
  for (let index = 0; index < columnCount; index += 1) {
    const at = storageAt + index * COLUMN_INFO_BYTES;
    const type = data.readUInt32LE(at + COLUMN_STORAGE_TYPE);
    if (![STORAGE_NONE, STORAGE_BITPACKED, STORAGE_PALLET, STORAGE_SIGNED].includes(type)) {
      throw new Db2FormatError(`Column ${index} uses storage type ${type}, which is not supported`);
    }
    columns.push({
      offsetBits: data.readUInt16LE(at),
      sizeBits: data.readUInt16LE(at + COLUMN_SIZE_BITS),
      type,
      palletOffset,
    });
    if (type === STORAGE_PALLET) {
      palletOffset += data.readUInt32LE(at + COLUMN_EXTRA_BYTES);
    }
  }
  return columns;
}

function readSections(data: Buffer, sectionCount: number): Section[] {
  const sections: Section[] = [];
  let firstRecord = 0;
  for (let section = 0; section < sectionCount; section += 1) {
    const at = HEADER_BYTES + section * SECTION_HEADER_BYTES;
    const recordCount = data.readUInt32LE(at + SECTION_RECORD_COUNT);
    sections.push({
      encrypted: data.readBigUInt64LE(at) !== 0n,
      fileOffset: data.readUInt32LE(at + SECTION_FILE_OFFSET),
      recordCount,
      stringBytes: data.readUInt32LE(at + SECTION_STRING_TABLE_BYTES),
      idBytes: data.readUInt32LE(at + SECTION_ID_LIST_BYTES),
      copyCount: data.readUInt32LE(at + SECTION_COPY_COUNT),
      firstRecord,
    });
    firstRecord += recordCount;
  }
  return sections;
}

function decodeValue(data: Buffer, column: Column, raw: bigint, palletAt: number): number {
  if (column.type === STORAGE_PALLET) {
    return data.readUInt32LE(palletAt + column.palletOffset + Number(raw) * 4);
  }
  if (column.type === STORAGE_SIGNED) {
    return Number(BigInt.asIntN(column.sizeBits, raw));
  }
  return Number(raw);
}

function readSection(data: Buffer, layout: Layout, section: Section): Map<number, Db2Row> {
  const { header, columns, palletAt, stringColumns } = layout;
  const { recordSize } = header;
  const recordsEnd = section.fileOffset + section.recordCount * recordSize;
  const idsAt = recordsEnd + section.stringBytes;
  const rows = new Map<number, Db2Row>();
  for (let index = 0; index < section.recordCount; index += 1) {
    const recordAt = section.fileOffset + index * recordSize;
    const values = columns.map((column, columnIndex): number | string => {
      const raw = readBits(data, recordAt, column.offsetBits, column.sizeBits);
      if (!stringColumns.includes(columnIndex)) {
        return decodeValue(data, column, raw, palletAt);
      }
      const relative =
        Number(raw) + index * recordSize + (column.offsetBits >> 3) - (header.totalRecords - section.firstRecord) * recordSize;
      return readString(data, recordsEnd + relative);
    });
    const id = header.hasIdList ? data.readUInt32LE(idsAt + index * 4) : Number(values[header.idIndex]);
    rows.set(id, { id, values });
  }
  return rows;
}

function addCopies(data: Buffer, section: Section, recordSize: number, rows: Map<number, Db2Row>): void {
  const copiesAt = section.fileOffset + section.recordCount * recordSize + section.stringBytes + section.idBytes;
  for (let index = 0; index < section.copyCount; index += 1) {
    const at = copiesAt + index * COPY_ENTRY_BYTES;
    const id = data.readUInt32LE(at);
    const source = rows.get(data.readUInt32LE(at + 4));
    if (source === undefined) {
      throw new Db2FormatError(`Copy row ${id} refers to a row that is not in its section`);
    }
    rows.set(id, { id, values: source.values });
  }
}

/**
 * Reads a WDC5 table into rows. Columns listed in `stringColumns` are
 * returned as strings, the others as numbers. Sections encrypted with a key
 * are skipped. A table without an ID list takes each row's ID from the
 * column the header names as its ID column. Relationship maps are not read,
 * and tables that use an offset map are not supported.
 */
export function readDb2(data: Buffer, stringColumns: readonly number[]): Db2Row[] {
  const header = readHeader(data);
  const storageAt = HEADER_BYTES + header.sectionCount * SECTION_HEADER_BYTES + header.columnCount * FIELD_STRUCTURE_BYTES;
  const layout: Layout = {
    header,
    columns: readColumns(data, storageAt, header.columnCount),
    palletAt: storageAt + header.storageBytes,
    stringColumns,
  };
  const rows: Db2Row[] = [];
  for (const section of readSections(data, header.sectionCount)) {
    if (section.encrypted) {
      continue;
    }
    const sectionRows = readSection(data, layout, section);
    addCopies(data, section, header.recordSize, sectionRows);
    rows.push(...sectionRows.values());
  }
  return rows;
}
