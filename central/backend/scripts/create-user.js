import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { text } from "node:stream/consumers";
import { loginSchema } from "../src/domain/contracts.js";
import { passwordRecord } from "../src/auth.js";
import { Store } from "../src/store.js";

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
  if (process.env.STORAGE === "memory")
    throw new Error("Configura o PostgreSQL no .env antes de criar contas");
  const password = await readPassword();
  const { email } = loginSchema.parse({ email: rawEmail.toLowerCase(), password });
  if (password.length < 12) throw new Error("Usa uma palavra-passe com pelo menos 12 caracteres");
  const store = new Store(false);
  try {
    const snapshot = await store.init();
    const legacy = role === "technician" ? snapshot?.technicians?.find(t => t.email.toLowerCase() === email) : null;
    const { salt, hash } = passwordRecord(password);
    const { rowCount } = await store.pool.query(`INSERT INTO users (id, email, name, role, password_salt, password_hash)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_salt = EXCLUDED.password_salt,
        password_hash = EXCLUDED.password_hash
      WHERE users.password_hash IS NULL AND users.role = EXCLUDED.role`,
      [legacy?.id ?? randomUUID(), email, rawName.trim(), role, salt, hash]);
    if (!rowCount) throw new Error("Já existe uma conta com esse email");
    console.log("Conta criada: " + email);
  } finally {
    await store.pool.end();
  }
}

createUser().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
