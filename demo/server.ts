import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DemoSession } from "./session.ts";

const HOST = process.env.HOST ?? (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const PORT = Number(process.env.PORT ?? "4173");
const ROOT = dirname(fileURLToPath(import.meta.url));
const MAX_BODY_BYTES = 8_192;

const session = new DemoSession();

export const ledgerServer: Server = createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    sendJson(res, 500, { ok: false, message });
  }
});

export function startLedgerServer(): void {
  ledgerServer.listen(PORT, HOST, () => {
    console.log(`Ledger test page: http://${HOST}:${PORT}`);
  });
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  startLedgerServer();
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://${HOST}:${PORT}`);

  if (req.method === "GET" && url.pathname === "/") {
    const html = await readFile(join(ROOT, "index.html"), "utf8");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/state") {
    const planId = url.searchParams.get("planId") ?? "";
    sendJson(res, 200, { ok: true, view: session.view(planId) });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/deposit") {
    const body = await readJson(req);
    const result = await session.deposit({
      planId: stringField(body, "planId"),
      amount: stringField(body, "amount"),
      txHash: stringField(body, "txHash"),
      reportedPriceUsd: stringField(body, "reportedPriceUsd"),
    });
    sendJson(res, result.ok ? 200 : 400, result);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/reset") {
    sendJson(res, 200, {
      ok: true,
      message: "The ledger was reset. Balances and deposits are empty.",
      view: session.reset(),
      steps: [
        {
          title: "Page asked to reset the ledger",
          detail: "The page posted a reset to the server.",
          state: "done",
        },
        {
          title: "Server replaced the in-memory ledger",
          detail: "Balances and deposits were cleared. The page reads the empty balance back from the ledger.",
          state: "done",
        },
      ],
    });
    return;
  }

  sendJson(res, 404, { ok: false, message: "Not found" });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new Error("Request body is too large");
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) {
    return {};
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}
