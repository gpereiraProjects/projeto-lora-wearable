import { randomBytes, createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
// Does not overwrite an existing device credential. The secret is only written to ignored guardian_tt_config.h.
const template = new URL("../../../firmware/tt_gps/guardian_tt_config.example.h", import.meta.url);
const destination = new URL("../../../firmware/tt_gps/guardian_tt_config.h", import.meta.url);
const token = randomBytes(32).toString("hex");
const text = (await readFile(template, "utf8")).replace(/^#define GUARDIAN_DEVICE_TOKEN\s+.*$/m, `#define GUARDIAN_DEVICE_TOKEN "${token}"`);
await writeFile(destination, text, { flag: "wx", mode: 0o600 });
console.log("Credencial gravada em " + fileURLToPath(destination));
console.log("Adicionar ao .env do backend (apenas o hash):");
console.log("DRONE_TT_TOKEN_SHA256=" + createHash("sha256").update(token).digest("hex"));
console.log("Editar Wi-Fi, URL e configuração HTTP/HTTPS no guardian_tt_config.h; reiniciar o backend depois de configurar o hash.");
