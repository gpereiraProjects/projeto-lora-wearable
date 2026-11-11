import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
export class Auth {
  accounts = [];
  sessions = new Map();
  constructor(technicians, password) {
    const add = (email, user) => {
      const salt = randomBytes(16);
      this.accounts.push({
        email,
        salt,
        hash: scryptSync(password, salt, 64),
        user,
      });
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
    const salt = a?.salt ?? Buffer.alloc(16);
    const hash = scryptSync(password, salt, 64);
    if (!a || !timingSafeEqual(a.hash, hash)) return null;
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
}
