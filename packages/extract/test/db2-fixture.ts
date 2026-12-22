export interface Column {
  bits: number;
  type: number;
  pallet?: number[];
}

export interface Section {
  key: bigint;
  rows: number[][];
  strings: string;
  ids: number[];
  copies: [number, number][];
}

function u32(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
}

export function buildDb2(columns: Column[], sections: Section[], recordSize: number, flags = 4, idIndex = 0): Buffer {
  const totalRecords = sections.reduce((sum, section) => sum + section.rows.length, 0);
  const palletValues = columns.flatMap((column) => column.pallet ?? []);
  const header = Buffer.concat([
    Buffer.from("WDC5"),
    u32(5),
    Buffer.alloc(128),
    u32(totalRecords),
    u32(columns.length),
    u32(recordSize),
    u32(0),
    u32(0),
    u32(0),
    u32(0),
    u32(0),
    u32(0),
    Buffer.from([flags, 0, idIndex, 0]),
    u32(columns.length),
    u32(0),
    u32(0),
    u32(columns.length * 24),
    u32(0),
    u32(palletValues.length * 4),
    u32(sections.length),
  ]);
  const fieldStructure = Buffer.alloc(columns.length * 4);
  let bitOffset = 0;
  const storage = Buffer.concat(
    columns.map((column) => {
      const info = Buffer.alloc(24);
      info.writeUInt16LE(bitOffset, 0);
      info.writeUInt16LE(column.bits, 2);
      info.writeUInt32LE((column.pallet?.length ?? 0) * 4, 4);
      info.writeUInt32LE(column.type, 8);
      bitOffset += column.bits;
      return info;
    }),
  );
  const pallet = Buffer.concat(palletValues.map(u32));
  const sectionHeaders = Buffer.alloc(sections.length * 40);
  const prefixLength = header.length + sectionHeaders.length + fieldStructure.length + storage.length + pallet.length;
  const bodies = sections.map((section) => {
    const records = Buffer.alloc(section.rows.length * recordSize);
    section.rows.forEach((row, index) => {
      let bit = 0;
      row.forEach((value, column) => {
        const width = columns[column]?.bits ?? 0;
        const raw = BigInt(value);
        for (let offset = 0; offset < width; offset += 1) {
          if ((raw >> BigInt(offset)) & 1n) {
            const at = index * recordSize + ((bit + offset) >> 3);
            records[at] = (records[at] ?? 0) | (1 << ((bit + offset) & 7));
          }
        }
        bit += width;
      });
    });
    return Buffer.concat([
      records,
      Buffer.from(section.strings),
      Buffer.concat(section.ids.map(u32)),
      Buffer.concat(section.copies.flatMap(([id, source]) => [u32(id), u32(source)])),
    ]);
  });
  let fileOffset = prefixLength;
  sections.forEach((section, index) => {
    const at = index * 40;
    sectionHeaders.writeBigUInt64LE(section.key, at);
    sectionHeaders.writeUInt32LE(fileOffset, at + 8);
    sectionHeaders.writeUInt32LE(section.rows.length, at + 12);
    sectionHeaders.writeUInt32LE(section.strings.length, at + 16);
    sectionHeaders.writeUInt32LE(section.ids.length * 4, at + 24);
    sectionHeaders.writeUInt32LE(section.copies.length, at + 36);
    fileOffset += bodies[index]?.length ?? 0;
  });
  return Buffer.concat([header, sectionHeaders, fieldStructure, storage, pallet, ...bodies]);
}
