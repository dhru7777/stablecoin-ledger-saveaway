import { ledgerServer } from "./demo/server.ts";

const port = Number(process.env.PORT ?? "4173");
const host = process.env.HOST ?? (process.env.PORT ? "0.0.0.0" : "127.0.0.1");

ledgerServer.listen(port, host, () => {
  console.log(`Ledger test page: http://${host}:${port}`);
});
