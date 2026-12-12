import { loadEnvironment } from "../src/config.js";
import { configuredDockerDatabase, Store } from "../src/persistence/store.js";

loadEnvironment();

async function probe(command) {
  if (command === "configuration") return { docker: configuredDockerDatabase() };
  const store = new Store(false);
  try {
    if (command === "version") {
      const { rows: [row] } = await store.pool.query({
        text: "SELECT current_setting('server_version_num')::integer AS version",
        query_timeout: 5000,
      });
      return { version: row.version };
    }
    if (command === "operator") {
      const { rows: [row] } = await store.pool.query({
        text: "SELECT EXISTS (SELECT 1 FROM users WHERE role = 'operator' AND password_hash IS NOT NULL) AS available",
        query_timeout: 5000,
      });
      return { operator: row.available };
    }
    throw new Error("UNKNOWN_COMMAND");
  } finally {
    await store.pool.end();
  }
}

try {
  console.log(JSON.stringify(await probe(process.argv[2])));
} catch (error) {
  // The launcher reports server error codes without logging credentials or the URL.
  console.log(JSON.stringify({ error: error.code ?? error.errors?.[0]?.code ?? "UNAVAILABLE" }));
}
