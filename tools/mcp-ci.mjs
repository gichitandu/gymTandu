// Prepara la pubblicazione del server MCP (mcp/) da GitHub Actions.
// Non crea né cancella dati dell'app: trova il database gymtrack-accounts esistente, crea (una sola volta)
// lo spazio KV per gli accessi OAuth e scrive una configurazione temporanea per wrangler (non salvata nel repo).
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "mcp",
);
const DB = "gymtrack-accounts",
  KV = "gymtrack-mcp-oauth";

function wrangler(args) {
  const result = spawnSync("npx", ["--yes", "wrangler@4", ...args], {
    cwd: os.tmpdir(),
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  if (result.error || result.status !== 0)
    throw Error(
      `Passaggio non riuscito: wrangler ${args.slice(0, 3).join(" ")}. ${(result.stderr || "").split("\n").filter(Boolean).slice(-3).join(" ")}`,
    );
  return result.stdout;
}
function jsonOut(text) {
  const start = text.search(/[[{]/);
  if (start < 0) throw Error("Risposta di Cloudflare non leggibile.");
  return JSON.parse(text.slice(start));
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

async function main() {
  const databases = jsonOut(wrangler(["d1", "list", "--json"]));
  const database = (
    Array.isArray(databases) ? databases : (databases.result ?? [])
  ).find((d) => d.name === DB);
  if (!database || !uuid.test(database.uuid || ""))
    throw Error(
      `Database ${DB} non trovato: pubblica prima GymTrack su questo account Cloudflare.`,
    );
  const listKv = () => {
    const out = jsonOut(wrangler(["kv", "namespace", "list"]));
    return (Array.isArray(out) ? out : []).find((n) => n.title === KV);
  };
  let kv = listKv();
  if (!kv) {
    wrangler(["kv", "namespace", "create", KV]);
    kv = listKv();
  }
  if (!kv?.id) throw Error(`Spazio KV ${KV} non disponibile.`);
  const config = JSON.parse(
    (await readFile(path.join(root, "wrangler.jsonc"), "utf8")).replace(
      /^\s*\/\/.*$/gm,
      "",
    ),
  );
  if (config.name !== "gymtrack-mcp")
    throw Error("Nome del Worker inatteso in mcp/wrangler.jsonc.");
  config.d1_databases = [
    { binding: "DB", database_name: DB, database_id: database.uuid },
  ];
  config.kv_namespaces = [{ binding: "OAUTH_KV", id: kv.id }];
  await writeFile(
    path.join(root, "wrangler.ci.jsonc"),
    JSON.stringify(config, null, 2) + "\n",
  );
  console.log(
    `Database ${DB} trovato, spazio KV ${KV} pronto: configurazione scritta.`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
