import net from "node:net";
import tls from "node:tls";

export type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  secure: boolean;
  startTls: boolean;
};

export function smtpConfig(): SmtpConfig | null {
  const host = process.env.GILDLINE_SMTP_HOST?.trim() ?? "";
  const from = process.env.GILDLINE_SMTP_FROM?.trim() ?? "";
  if (!host || !from) return null;
  const port = Number(process.env.GILDLINE_SMTP_PORT ?? "587");
  const secure = process.env.GILDLINE_SMTP_SECURE === "true" || port === 465;
  return {
    host,
    port: Number.isFinite(port) ? port : 587,
    user: process.env.GILDLINE_SMTP_USER?.trim() ?? "",
    pass: process.env.GILDLINE_SMTP_PASS ?? "",
    from,
    secure,
    startTls: !secure && process.env.GILDLINE_SMTP_STARTTLS !== "false",
  };
}

export async function sendSmtpMail(config: SmtpConfig, to: string, subject: string, text: string): Promise<void> {
  const from = smtpEnvelopeAddress(config.from, "From");
  const recipient = smtpEnvelopeAddress(to, "To");
  const safeSubject = smtpSubject(subject);
  const safeText = smtpDataBody(text);
  let socket: net.Socket = await connect(config);
  let replies = replyReader(socket);
  try {
    expectCode(await replies.next(), 220);
    await command(socket, replies, "EHLO gildline", 250);
    if (config.startTls) {
      await command(socket, replies, "STARTTLS", 220);
      socket = await startTls(socket, config.host);
      replies = replyReader(socket);
      await command(socket, replies, "EHLO gildline", 250);
    }
    if (config.user) {
      await command(socket, replies, "AUTH LOGIN", 334);
      await command(socket, replies, Buffer.from(config.user).toString("base64"), 334);
      await command(socket, replies, Buffer.from(config.pass).toString("base64"), 235);
    }
    await command(socket, replies, `MAIL FROM:<${from}>`, 250);
    await command(socket, replies, `RCPT TO:<${recipient}>`, 250);
    await command(socket, replies, "DATA", 354);
    const body = [`From: ${from}`, `To: ${recipient}`, `Subject: ${safeSubject}`, "", safeText, "."].join("\r\n");
    socket.write(`${body}\r\n`);
    expectCode(await replies.next(), 250);
    await command(socket, replies, "QUIT", 221);
  } finally {
    socket.end();
  }
}

const SMTP_CONTROL = /[\u0000-\u001f\u007f]/g;

export function smtpEnvelopeAddress(value: string, field: string): string {
  const address = value.trim();
  SMTP_CONTROL.lastIndex = 0;
  if (!address || SMTP_CONTROL.test(address) || address.includes("<") || address.includes(">")) {
    throw new Error(`${field} is not a valid email address`);
  }
  return address;
}

export function smtpSubject(value: string): string {
  return value.replace(SMTP_CONTROL, " ").replace(/\s+/g, " ").trim();
}

export function smtpDataBody(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n/g, "\r\n");
  return normalized.replace(/^\./gm, "..");
}

function connect(config: SmtpConfig): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = config.secure
      ? tls.connect({ host: config.host, port: config.port, servername: config.host })
      : net.connect({ host: config.host, port: config.port });
    socket.setTimeout(10_000, () => {
      socket.destroy();
      reject(new Error("The SMTP relay did not respond."));
    });
    socket.once("error", reject);
    socket.once(config.secure ? "secureConnect" : "connect", () => resolve(socket));
  });
}

function startTls(socket: net.Socket, host: string): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const secured = tls.connect({ socket, servername: host, rejectUnauthorized: process.env.GILDLINE_SMTP_TLS_REJECT !== "false" });
    secured.once("error", reject);
    secured.once("secureConnect", () => resolve(secured));
  });
}

function replyReader(socket: net.Socket): { next: () => Promise<string> } {
  let buffer = "";
  const waiting: Array<{ resolve: (line: string) => void; reject: (error: Error) => void }> = [];
  const queued: string[] = [];
  let failure: Error | null = null;

  const fail = (error: Error) => {
    if (failure) return;
    failure = error;
    while (waiting.length > 0) waiting.shift()?.reject(error);
  };

  socket.setTimeout(10_000, () => {
    socket.destroy();
    fail(new Error("The SMTP relay did not respond."));
  });
  socket.on("data", (chunk) => {
    buffer += String(chunk);
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!/^\d{3} /.test(line)) continue;
      const waiter = waiting.shift();
      if (waiter) waiter.resolve(line);
      else queued.push(line);
    }
  });
  socket.on("error", () => fail(new Error("The SMTP relay closed the connection.")));
  socket.on("close", () => fail(new Error("The SMTP relay closed the connection.")));
  return {
    next() {
      if (failure) return Promise.reject(failure);
      const ready = queued.shift();
      if (ready) return Promise.resolve(ready);
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
  };
}

async function command(socket: net.Socket, replies: { next: () => Promise<string> }, line: string, code: number): Promise<void> {
  socket.write(`${line}\r\n`);
  expectCode(await replies.next(), code);
}

function expectCode(line: string, code: number): void {
  if (!line.startsWith(String(code))) throw new Error("The SMTP relay rejected the alert.");
}
