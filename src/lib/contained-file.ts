import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { isInside } from "./safe-path";

export async function readContainedFile(root: string, filePath: string): Promise<{ body: Buffer; file: string } | null> {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, filePath || "index.html");
  if (!isInside(resolvedRoot, resolved)) return null;
  try {
    const rootInfo = await lstat(resolvedRoot);
    if (!rootInfo.isDirectory()) return null;
    const relative = path.relative(resolvedRoot, resolved);
    let current = resolvedRoot;
    if (relative) {
      for (const segment of relative.split(path.sep)) {
        if (!segment || segment === "." || segment === "..") return null;
        current = path.join(current, segment);
        const info = await lstat(current);
        if (info.isSymbolicLink()) return null;
        if (current !== resolved && !info.isDirectory()) return null;
      }
    }
    let file = resolved;
    const selected = await lstat(file);
    if (selected.isSymbolicLink()) return null;
    if (selected.isDirectory()) file = path.join(file, "index.html");
    const fileInfo = await lstat(file);
    if (!fileInfo.isFile()) return null;
    const [realRoot, realFile] = await Promise.all([
      realpath(/* turbopackIgnore: true */ resolvedRoot),
      realpath(/* turbopackIgnore: true */ file),
    ]);
    if (!isInside(realRoot, realFile)) return null;
    return { body: await readFile(/* turbopackIgnore: true */ realFile), file };
  } catch {
    return null;
  }
}
