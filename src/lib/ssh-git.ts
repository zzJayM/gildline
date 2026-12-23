import { spawn, spawnSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Server, utils } from "ssh2";
import { actorForGit, actorForUser, findWorkspaceBySlug, userBelongsToWorkspace } from "./accounts";
import { runWithActor } from "./actor";
import { dataRoot } from "./data-root";
import { installRepoGuards } from "./protect";
import { getRepository, repoDiskPath } from "./repos";
import { userForPublicKey } from "./ssh-keys";
import { ready } from "./store";

const state = globalThis as unknown as { gildlineSsh?: Server; gildlineSshPort?: number };

export function sshPort(): number {
  return state.gildlineSshPort ?? Number(process.env.GILDLINE_SSH_PORT || 2222);
}

export async function startSshGitServer(port = sshPort()): Promise<number> {
  if (state.gildlineSsh) return sshPort();
  await ready();
  const key = await hostKey();
  const server = new Server({ hostKeys: [key] }, (client) => {
    let userId = "";
    client.on("authentication", (ctx) => {
      void (async () => {
        try {
          await ready();
          if (ctx.method === "password") {
            const actor = await actorForGit(ctx.username, ctx.password);
            if (!actor) return ctx.reject();
            userId = actor.userId;
            ctx.accept();
            return;
          }
          if (ctx.method === "publickey") {
            const found = await userForPublicKey(ctx.key.data);
            const decision = sshPublicKeyAuth({
              knownUser: found,
              keyData: ctx.key.data,
              signature: ctx.signature,
              blob: ctx.blob,
              hashAlgo: ctx.hashAlgo,
            });
            if (!decision.accept) return ctx.reject();
            if (decision.userId) userId = decision.userId;
            ctx.accept();
            return;
          }
          ctx.reject(["password", "publickey"]);
        } catch {
          ctx.reject();
        }
      })();
    });
    client.on("ready", () => {
      client.on("session", (accept) => {
        const session = accept();
        session.on("exec", (acceptExec, _reject, info) => {
          const stream = acceptExec();
          void handleExec(userId, info.command, stream);
        });
      });
    });
    client.on("error", () => undefined);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  state.gildlineSsh = server;
  state.gildlineSshPort = typeof address === "object" && address ? address.port : port;
  return sshPort();
}

async function handleExec(userId: string, command: string, stream: NodeJS.ReadWriteStream & { exit: (code: number) => void; stderr: NodeJS.WritableStream }) {
  const match = command.match(/^(git-upload-pack|git-receive-pack)\s+'?\/?([^'/]+)\/([^'/]+?)(?:\.git)?'?$/);
  if (!match || !userId) {
    stream.stderr.write("Gildline SSH accepts git-upload-pack and git-receive-pack only.\n");
    stream.exit(1);
    stream.end();
    return;
  }
  const workspace = await findWorkspaceBySlug(match[2]);
  if (!workspace || !(await userBelongsToWorkspace(userId, workspace.id))) {
    stream.stderr.write("Repository not found.\n");
    stream.exit(1);
    stream.end();
    return;
  }
  const actor = await actorForUser(userId, workspace.id);
  await runWithActor(actor, async () => {
    const repo = await getRepository(match[3]);
    if (!repo) {
      stream.stderr.write("Repository not found.\n");
      stream.exit(1);
      stream.end();
      return;
    }
    await installRepoGuards(repo);
    const child = spawn(match[1], [repoDiskPath(repo.workspaceId, repo.name)], {
      stdio: ["pipe", "pipe", "pipe"],
      env: sshGitEnv() as NodeJS.ProcessEnv,
    });
    stream.on("data", (chunk) => {
      child.stdin.write(chunk);
    });
    stream.on("end", () => child.stdin.end());
    child.stdout.on("data", (chunk) => {
      stream.write(chunk);
    });
    child.stderr.on("data", (chunk) => stream.stderr.write(chunk));
    child.on("error", (error) => {
      stream.stderr.write(`${error.message}\n`);
      stream.exit(1);
      stream.end();
    });
    child.on("close", (code) => {
      stream.exit(code ?? 1);
      stream.end();
    });
  });
}

export function sshGitEnv(): Record<string, string> {
  const env: Record<string, string> = { GILDLINE_PROTECTED_WRITE: "" };
  for (const key of ["PATH", "HOME", "TMPDIR"] as const) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
}

export function publicKeySignatureValid(
  keyData: Buffer,
  signature: Buffer,
  blob: Buffer,
  hashAlgo?: string,
): boolean {
  const parsed = utils.parseKey(keyData);
  if (parsed instanceof Error) return false;
  try {
    return parsed.verify(blob, signature, hashAlgo);
  } catch {
    return false;
  }
}

export function sshPublicKeyAuth(input: {
  knownUser: string | null;
  keyData: Buffer;
  signature?: Buffer;
  blob?: Buffer;
  hashAlgo?: string;
}): { accept: boolean; userId: string } {
  if (!input.knownUser) return { accept: false, userId: "" };
  if (!input.signature) return { accept: true, userId: "" };
  if (!input.blob || !publicKeySignatureValid(input.keyData, input.signature, input.blob, input.hashAlgo)) {
    return { accept: false, userId: "" };
  }
  return { accept: true, userId: input.knownUser };
}

async function hostKey(): Promise<Buffer> {
  const dir = path.join(dataRoot(), "ssh");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, "host_ed25519");
  try {
    return await readFile(file);
  } catch {
    const result = spawnSync("ssh-keygen", ["-t", "ed25519", "-f", file, "-N", "", "-q"], { encoding: "utf8" });
    if (result.status !== 0) throw new Error(result.stderr || "Could not create an SSH host key");
    return readFile(file);
  }
}
