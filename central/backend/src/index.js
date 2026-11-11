import "dotenv/config";
import { Engine } from "./engine.js";
import { Store } from "./store.js";
import { Auth } from "./auth.js";
import { createApplication } from "./app.js";
const store = new Store(process.env.STORAGE === "memory");
const engine = new Engine(store.pool ? "postgres" : "memory");
const restored = await store.init();
if (restored) engine.restore(restored);
engine.seed();
const password = process.env.DEMO_PASSWORD ?? "CHANGE_ME_DEV_ONLY";
if (!process.env.DEMO_PASSWORD)
  console.log(
    "Contas locais de demonstração ativas; consultar README. Não publicar com estas credenciais.",
  );
const auth = new Auth(engine.technicians, password);
const runtime = createApplication(engine, store, auth);
await runtime.change(() => engine.tick());
const timer = setInterval(() => {
  void runtime.change(() => engine.tick()).catch(() => {});
}, 3000);
runtime.server.listen(
  Number(process.env.PORT ?? 3001),
  process.env.HOST ?? "127.0.0.1",
  () =>
    console.log(
      "LoRa Guardian API: http://localhost:" +
        (process.env.PORT ?? 3001) +
        " (" +
        engine.storage +
        ")",
    ),
);
async function stop() {
  clearInterval(timer);
  await runtime.drain();
  runtime.closeSockets();
  runtime.server.close();
  await store.pool?.end();
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
