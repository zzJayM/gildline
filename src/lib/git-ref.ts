import { InputError } from "./validate";

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const REF_CHARACTERS = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const COMMIT_ID = /^[0-9a-f]{4,64}$/;

export function assertGitRef(value: string, field = "Ref"): string {
  const ref = value.trim();
  if (!ref || ref.length > 200) throw new InputError(`${field} is not valid`);
  if (ref === "HEAD" || COMMIT_ID.test(ref)) return ref;
  if (
    ref.startsWith("-") ||
    ref.startsWith(".") ||
    ref.endsWith(".") ||
    ref.endsWith("/") ||
    ref.endsWith(".lock") ||
    ref.includes("..") ||
    ref.includes("//") ||
    ref.includes("@{") ||
    /[~^:?*[\\\s]/.test(ref) ||
    CONTROL_CHARACTERS.test(ref) ||
    !REF_CHARACTERS.test(ref)
  ) {
    throw new InputError(`${field} is not valid`);
  }
  for (const part of ref.split("/")) {
    if (!part || part.startsWith(".") || part.endsWith(".lock") || part.endsWith(".")) {
      throw new InputError(`${field} is not valid`);
    }
  }
  return ref;
}

export function assertGitBranch(value: string, field = "Branch"): string {
  const branch = assertGitRef(value, field);
  if (branch === "HEAD" || COMMIT_ID.test(branch)) throw new InputError(`${field} is not valid`);
  return branch;
}

export function assertRepoPath(value: string, field = "Path"): string {
  const cleaned = value.trim().replace(/^\/+|\/+$/g, "");
  if (!cleaned) return "";
  if (cleaned.length > 240 || cleaned.includes("\\") || CONTROL_CHARACTERS.test(cleaned)) {
    throw new InputError(`${field} is not valid`);
  }
  for (const part of cleaned.split("/")) {
    if (!part || part === "." || part === ".." || part.startsWith("-")) {
      throw new InputError(`${field} is not valid`);
    }
  }
  return cleaned;
}

export function gitTreeSpec(ref: string, treePath = ""): string {
  const safeRef = assertGitRef(ref);
  const safePath = assertRepoPath(treePath);
  return safePath ? `${safeRef}:${safePath}` : safeRef;
}
