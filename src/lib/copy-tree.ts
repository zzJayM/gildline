import { lstatSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";

export function shouldCopyReleaseEntry(source: string, sourceRoot: string): boolean {
  if (lstatSync(source).isSymbolicLink()) return false;
  const relative = path.relative(sourceRoot, source);
  return !relative.split(path.sep).includes(".git");
}

export async function copyReleaseTree(source: string, target: string): Promise<void> {
  await rm(target, { recursive: true, force: true });
  await mkdir(path.dirname(target), { recursive: true });
  await cp(source, target, {
    recursive: true,
    filter: (entry) => shouldCopyReleaseEntry(entry, source),
  });
}
