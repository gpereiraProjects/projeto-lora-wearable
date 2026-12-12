import { ttnDownlinkConfig } from "../config.js";
import { DOWNLINK_FPORT } from "./protocol.js";
const commandBytes = Buffer.from("RESET_NORMAL", "ascii");

export async function enqueueResetNormal(deviceId, requestId) {
  const { baseUrl, applicationId, apiKey } = ttnDownlinkConfig();

  const endpoint = `${baseUrl}/api/v3/as/applications/${encodeURIComponent(applicationId)}/devices/${encodeURIComponent(deviceId)}/down/push`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "User-Agent": "LoRa-Guardian/1.0",
    },
    body: JSON.stringify({
      downlinks: [{
        f_port: DOWNLINK_FPORT,
        frm_payload: commandBytes.toString("base64"),
        priority: "NORMAL",
        confirmed: false,
        correlation_ids: [`guardian-reset:${requestId}`],
      }],
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 240);
    throw new Error(`TTN recusou o downlink (${response.status})${detail ? `: ${detail}` : ""}`);
  }
}
