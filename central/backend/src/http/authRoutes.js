import { loginSchema } from "../domain/contracts.js";
import { httpConfig } from "../config.js";

export function registerAuthRoutes(context) {
  const { app, auth, publish } = context;
  const failures = new Map();
  app.post("/api/auth/login", async (q, r) => {
    const ip = q.ip ?? "local",
      now = Date.now(),
      f = failures.get(ip);
    if (f && f.until > now && f.count >= 10) {
      r.status(429).json({
        error: "Demasiadas tentativas. Tenta novamente mais tarde.",
      });
      return;
    }
    const data = loginSchema.safeParse(q.body);
    let login;
    try {
      if (data.success) login = await auth.login(data.data.email, data.data.password);
    } catch {
      r.status(503).json({ error: "Autenticação temporariamente indisponível" });
      return;
    }
    if (!login) {
      const latest = failures.get(ip);
      failures.set(ip, {
        count: latest && latest.until > now ? latest.count + 1 : 1,
        until: now + 15 * 60000,
      });
      r.status(401).json({ error: "Credenciais inválidas" });
      return;
    }
    failures.delete(ip);
    r.setHeader(
      "Set-Cookie",
      "guardian_session=" +
        login.token +
        "; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800" +
        (httpConfig().cookieSecure ? "; Secure" : ""),
    );
    r.json(login.user);
  });
  app.post("/api/auth/logout", (q, r) => {
    auth.logout(q.headers.cookie);
    publish();
    r.setHeader(
      "Set-Cookie",
      "guardian_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
    );
    r.json({ ok: true });
  });
}

export function registerSessionRoutes(context) {
  const { app, users, snapshotForUser } = context;
  app.get("/api/auth/me", (q, r) => r.json(users.get(q)));
  app.get("/api/state", (q, r) =>
    r.json(snapshotForUser(users.get(q))),
  );
}
