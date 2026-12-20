import { currentWorkspaceId } from "./actor";
import { iso, newId, sql } from "./db";
import { sendSmtpMail, smtpConfig } from "./smtp";
import { InputError } from "./validate";

export type AlertChannel = {
  id: string;
  kind: "email" | "slack" | "pagerduty";
  label: string;
  destination: string;
  configured: boolean;
  enabled: boolean;
  createdAt: string;
};

export type AlertDelivery = {
  id: string;
  kind: string;
  status: string;
  detail: string;
  createdAt: string;
};

export function deliveryMode(): "record" | "live" {
  return process.env.GILDLINE_ALERT_DELIVERY === "live" ? "live" : "record";
}

export async function listChannels(): Promise<AlertChannel[]> {
  const rows = await sql<Record<string, unknown>>("select * from alert_channels where workspace_id = $1 order by created_at", [
    await currentWorkspaceId(),
  ]);
  return rows.map(mapChannel);
}

export async function saveChannel(input: {
  kind: "email" | "slack" | "pagerduty";
  label: string;
  destination: string;
  secret: string;
}): Promise<AlertChannel> {
  const destination = input.destination.trim();
  const secret = input.secret.trim();
  if (input.kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination)) {
    throw new InputError("Enter an email address for this channel");
  }
  if (input.kind === "slack") {
    const { assertSlackWebhook } = await import("./outbound");
    assertSlackWebhook(destination);
  }
  if (input.kind === "pagerduty" && !secret) throw new InputError("Enter a PagerDuty routing key");
  const workspaceId = await currentWorkspaceId();
  const id = newId();
  await sql(
    `insert into alert_channels (id, workspace_id, kind, label, destination, secret, enabled, created_at)
     values ($1,$2,$3,$4,$5,$6,true,$7)`,
    [id, workspaceId, input.kind, input.label, destination, secret, new Date().toISOString()],
  );
  const rows = await sql<Record<string, unknown>>("select * from alert_channels where id = $1", [id]);
  return mapChannel(rows[0]);
}

export async function listDeliveries(): Promise<AlertDelivery[]> {
  const rows = await sql<Record<string, unknown>>(
    "select * from alert_deliveries where workspace_id = $1 order by created_at desc limit 30",
    [await currentWorkspaceId()],
  );
  return rows.map((row) => ({
    id: String(row.id),
    kind: String(row.kind),
    status: String(row.status),
    detail: String(row.detail),
    createdAt: iso(row.created_at),
  }));
}

export async function deliverFiring(firingId: string, message: string): Promise<void> {
  const workspaceId = await currentWorkspaceId();
  const channels = await sql<Record<string, unknown>>(
    "select * from alert_channels where workspace_id = $1 and enabled = true",
    [workspaceId],
  );
  if (channels.length === 0) {
    await record(workspaceId, firingId, null, "none", "not_configured", "No email, Slack, or PagerDuty destination is configured.");
    return;
  }
  for (const channel of channels) {
    const kind = String(channel.kind);
    const destination = String(channel.destination ?? "");
    const secret = String(channel.secret ?? "");
    if (!destination || (kind !== "email" && !secret)) {
      await record(workspaceId, firingId, String(channel.id), kind, "not_configured", `${kind} delivery is not configured.`);
      continue;
    }
    if (kind === "email" && deliveryMode() === "live" && !smtpConfig()) {
      await record(
        workspaceId,
        firingId,
        String(channel.id),
        kind,
        "not_configured",
        "Email delivery needs an SMTP relay. This alert was not sent.",
      );
      continue;
    }
    if (deliveryMode() !== "live") {
      await record(
        workspaceId,
        firingId,
        String(channel.id),
        kind,
        "recorded",
        `Recorded a ${kind} delivery for local testing. Nothing was sent.`,
      );
      continue;
    }
    try {
      await sendLive(kind, destination, secret, message);
      await record(workspaceId, firingId, String(channel.id), kind, "sent", `Sent the alert through ${kind}.`);
    } catch (error) {
      await record(
        workspaceId,
        firingId,
        String(channel.id),
        kind,
        "failed",
        error instanceof Error ? error.message : "Delivery failed",
      );
    }
  }
}

async function sendLive(kind: string, destination: string, secret: string, message: string): Promise<void> {
  if (kind === "slack") {
    const { assertSlackWebhook } = await import("./outbound");
    assertSlackWebhook(destination);
    const response = await fetch(destination, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: message }),
      redirect: "manual",
    });
    if (!response.ok) throw new Error("Slack rejected the alert");
    return;
  }
  if (kind === "pagerduty") {
    const response = await fetch(pagerDutyUrl(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        routing_key: secret,
        event_action: "trigger",
        payload: { summary: message, source: "gildline", severity: "error" },
      }),
    });
    if (!response.ok) throw new Error("PagerDuty rejected the alert");
    return;
  }
  if (kind === "email") {
    const config = smtpConfig();
    if (!config) throw new Error("Email delivery needs an SMTP relay.");
    await sendSmtpMail(config, destination, "Gildline alert", message);
    return;
  }
  throw new InputError("Unknown delivery channel");
}

async function record(
  workspaceId: string,
  firingId: string,
  channelId: string | null,
  kind: string,
  status: string,
  detail: string,
): Promise<void> {
  await sql(
    `insert into alert_deliveries (id, workspace_id, firing_id, channel_id, kind, status, detail, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [newId(), workspaceId, firingId, channelId, kind, status, detail, new Date().toISOString()],
  );
}

function pagerDutyUrl(): string {
  const configured = process.env.GILDLINE_PAGERDUTY_URL?.trim() ?? "";
  if (!configured) return "https://events.pagerduty.com/v2/enqueue";
  const url = new URL(configured);
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error("PagerDuty delivery needs an https address");
  }
  return configured;
}

function mapChannel(row: Record<string, unknown>): AlertChannel {
  const kind = row.kind === "slack" || row.kind === "pagerduty" ? row.kind : "email";
  const destination = String(row.destination ?? "");
  const secret = String(row.secret ?? "");
  return {
    id: String(row.id),
    kind,
    label: String(row.label),
    destination,
    configured: Boolean(destination && (kind === "email" || secret)),
    enabled: row.enabled === true || row.enabled === "t" || row.enabled === "true",
    createdAt: iso(row.created_at),
  };
}
