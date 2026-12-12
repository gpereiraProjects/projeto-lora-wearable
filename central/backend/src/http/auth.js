import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

export function passwordRecord(password) {
  const salt = randomBytes(16);
  return { salt, hash: scryptSync(password, salt, 64) };
}

function userIdentity({ id, name, role }) {
  return { id, name, role, ...(role === "technician" ? { technicianId: id } : {}) };
}

function emailAlreadyUsed() {
  return Object.assign(new Error("Já existe uma conta com esse email."), { status: 409 });
}

export class Auth {
  accounts = [];
  sessions = new Map();
  revokedIds = new Set();
  constructor(technicians, password) {
    if (password === undefined) return;
    const add = (email, user) => {
      this.accounts.push({ email, ...passwordRecord(password), user });
    };
    add("operador@guardian.local", {
      id: "operator",
      name: "Operador de demonstração",
      role: "operator",
    });
    for (const t of technicians)
      add(t.email, {
        id: t.id,
        name: t.name,
        role: "technician",
        technicianId: t.id,
      });
  }
  login(email, password) {
    const a = this.accounts.find((a) => a.email === email.toLowerCase());
    return this.loginAccount(a, password);
  }
  async createAccount({ email, name, role, password }, id = randomUUID()) {
    if (this.accounts.some((account) => account.email === email)) throw emailAlreadyUsed();
    const account = { id, email, name, role };
    this.accounts.push({ email, ...passwordRecord(password), user: userIdentity(account) });
    return account;
  }
  loginAccount(a, password) {
    const salt = a?.salt ?? Buffer.alloc(16);
    const hash = scryptSync(password, salt, 64);
    if (!a || this.revokedIds.has(a.user.id) || !timingSafeEqual(a.hash, hash)) return null;
    const token = randomBytes(32).toString("hex");
    this.sessions.set(token, {
      user: a.user,
      expires: Date.now() + 8 * 3600000,
    });
    return { token, user: a.user };
  }
  resolve(cookie) {
    const token = cookie
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("guardian_session="))
      ?.slice("guardian_session=".length);
    if (!token) return null;
    const s = this.sessions.get(token);
    if (!s || s.expires < Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    return s.user;
  }
  logout(cookie) {
    const token = cookie
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("guardian_session="))
      ?.slice("guardian_session=".length);
    if (token) this.sessions.delete(token);
  }
  revokeTechnician(id) {
    this.revokedIds.add(id);
    this.accounts = this.accounts.filter((account) => account.user.id !== id);
    for (const [token, session] of this.sessions) if (session.user.id === id) this.sessions.delete(token);
  }
}

export class PostgresAuth extends Auth {
  constructor(pool) {
    super();
    this.pool = pool;
  }
  async createAccount({ email, name, role, password }, id = randomUUID()) {
    const { salt, hash } = passwordRecord(password);
    const { rows: [account] } = await this.pool.query(`INSERT INTO users (id, email, name, role, password_salt, password_hash)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_salt = EXCLUDED.password_salt,
        password_hash = EXCLUDED.password_hash
      WHERE users.password_hash IS NULL AND users.role = EXCLUDED.role
      RETURNING id, email, name, role`, [id, email, name, role, salt, hash]);
    if (!account) throw emailAlreadyUsed();
    return account;
  }

  async login(email, password) {
    const { rows: [row] } = await this.pool.query(
      "SELECT id, name, role, password_salt, password_hash FROM users WHERE email = $1 AND password_hash IS NOT NULL",
      [email.toLowerCase()],
    );
    if (!row) return this.loginAccount(null, password);
    return this.loginAccount({ user: userIdentity(row), salt: row.password_salt, hash: row.password_hash }, password);
  }
}
