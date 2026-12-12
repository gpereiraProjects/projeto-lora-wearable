import { loadEnvironment, storageConfig } from "../src/config.js";
loadEnvironment();
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { text } from "node:stream/consumers";
import { createAccountSchema } from "../src/domain/contracts.js";
import { PostgresAuth } from "../src/http/auth.js";
import { Store } from "../src/persistence/store.js";

async function readPassword() {
  if (!process.stdin.isTTY) return (await text(process.stdin)).replace(/\r?\n$/, "");
  const output = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const input = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  process.stderr.write("Palavra-passe da conta (mínimo 12 caracteres): ");
  try {
    return await input.question("", { signal: AbortSignal.timeout(300000) });
  } finally {
    input.close();
    process.stderr.write("\n");
  }
}

async function createUser() {
  const [role, rawEmail, rawName] = process.argv.slice(2);
  if (!["operator", "technician"].includes(role) || !rawEmail || !rawName?.trim())
    throw new Error("Uso: npm run user:create -- <operator|technician> <email> \"<nome>\"");
  if (storageConfig().memory)
    throw new Error("Configura o PostgreSQL no .env antes de criar contas");
  const password = await readPassword();
  const account = createAccountSchema.parse({ role, email: rawEmail, name: rawName, password });
  const store = new Store(false);
  try {
    const snapshot = await store.init();
    const legacy = role === "technician"
      ? snapshot?.technicians?.find((technician) => technician.email.toLowerCase() === account.email) : null;
    await new PostgresAuth(store.pool).createAccount(account, legacy?.id);
    console.log("Conta criada: " + account.email);
  } finally {
    await store.pool.end();
  }
}

createUser().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
