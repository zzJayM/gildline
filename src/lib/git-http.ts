export const MAX_GIT_BODY_BYTES = 50 * 1024 * 1024;

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export function gitPathAllowed(segments: string[] | undefined): boolean {
  return (segments ?? []).every((segment) => segment !== ".." && !CONTROL_CHARACTERS.test(segment));
}

export function gitBodyDecision(contentLength: string | null, actualBytes?: number): "ok" | "invalid" | "too-large" {
  if (contentLength !== null) {
    const header = contentLength.trim();
    if (!/^\d+$/.test(header)) return "invalid";
    const declared = Number(header);
    if (!Number.isSafeInteger(declared)) return "invalid";
    if (declared > MAX_GIT_BODY_BYTES) return "too-large";
  }
  if (actualBytes !== undefined && actualBytes > MAX_GIT_BODY_BYTES) return "too-large";
  return "ok";
}

export function gitBackendEnv(input: {
  projectRoot: string;
  pathInfo: string;
  method: string;
  query: string;
  contentType: string;
  contentLength: number;
  remoteUser: string;
}): Record<string, string> {
  const env: Record<string, string> = {
    GIT_PROJECT_ROOT: input.projectRoot,
    GIT_HTTP_EXPORT_ALL: "1",
    PATH_INFO: input.pathInfo,
    REQUEST_METHOD: input.method,
    QUERY_STRING: input.query,
    CONTENT_TYPE: input.contentType,
    CONTENT_LENGTH: String(input.contentLength),
    REMOTE_USER: input.remoteUser,
  };
  for (const key of ["PATH", "HOME", "TMPDIR"] as const) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
}
