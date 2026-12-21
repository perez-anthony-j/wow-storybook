const CLIENT_FILE_PATTERNS = [
  /(^|\/)client-data\//,
  /\.blp$/i,
  /\.slug$/i,
  /(^|\/)Blizzard_[^/]+(\/|$)/i,
  /\.ttf$/i,
];

export function findClientFiles(paths: readonly string[]): string[] {
  return paths.filter((path) => {
    const normalized = path.replaceAll("\\", "/");
    return CLIENT_FILE_PATTERNS.some((pattern) => pattern.test(normalized));
  });
}
