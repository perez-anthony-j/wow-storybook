export interface BuildInfoEntry {
  product: string;
  version: string;
  branch: string;
  active: boolean;
}

export function parseBuildInfo(text: string): BuildInfoEntry[] {
  const [header, ...rows] = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (header === undefined) {
    return [];
  }
  const columns = header.split("|").map((column) => column.split("!")[0] ?? "");
  const column = (name: string) => columns.indexOf(name);
  const productAt = column("Product");
  const versionAt = column("Version");
  const branchAt = column("Branch");
  const activeAt = column("Active");
  return rows.map((row) => {
    const cells = row.split("|");
    return {
      product: cells[productAt] ?? "",
      version: cells[versionAt] ?? "",
      branch: cells[branchAt] ?? "",
      active: cells[activeAt] === "1",
    };
  });
}
