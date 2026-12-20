import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach } from "vitest";
import { signUp } from "../src/lib/accounts";
import { setFallbackActor } from "../src/lib/actor";
import { ready } from "../src/lib/store";

process.env.GILDLINE_PGLITE_MEMORY = "1";
process.env.GILDLINE_DATA_ROOT = mkdtempSync(path.join(tmpdir(), "gildline-data-"));
delete process.env.DATABASE_URL;
delete process.env.CURSOR_APP_ID;
delete process.env.GILDLINE_ALERT_DELIVERY;
delete process.env.GILDLINE_DEPLOY_TARGET;
process.env.GILDLINE_VULN_DB = "off";

beforeEach(async () => {
  await ready();
  const actor = await signUp({
    email: `owner-${crypto.randomUUID()}@example.com`,
    name: "Test Owner",
    password: "password1",
  });
  setFallbackActor(actor);
});
