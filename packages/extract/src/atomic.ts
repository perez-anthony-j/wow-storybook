import { access, rename, rm } from "node:fs/promises";

export async function replaceDirectory(staged: string, target: string): Promise<void> {
  const exists = await access(target).then(
    () => true,
    () => false,
  );
  if (!exists) {
    await rename(staged, target);
    return;
  }
  const retired = `${target}.old-${process.pid}`;
  await rename(target, retired);
  await rename(staged, target);
  await rm(retired, { recursive: true, force: true });
}
