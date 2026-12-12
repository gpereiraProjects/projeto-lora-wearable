import mqtt from "mqtt";
import { bindTtnDeviceSchema, devEuiSchema } from "../domain/contracts.js";

const UPLINK_LOG_LIMIT = 200;

export function startTtnMqtt({ ingest, onDiagnostics = () => {}, env = process.env, connect = mqtt.connect, logger = console }) {
  const diagnostics = {
    connection: "disabled", lastConnectedAt: null, issue: null,
    lastUplink: null, lastAccepted: null, lastRejected: null,
    log: [], logLimit: UPLINK_LOG_LIMIT,
    counts: { received: 0, accepted: 0, rejected: 0, duplicate: 0 },
  };
  function update(fields) {
    Object.assign(diagnostics, fields);
    onDiagnostics({ ...diagnostics });
  }
  function forgetDevice({ devEui, ttnDeviceId }) {
    const matches = (entry) => entry && ((devEui && entry.devEui === devEui) || (ttnDeviceId && entry.ttnDeviceId === ttnDeviceId));
    update({ log: diagnostics.log.filter((entry) => !matches(entry)),
      ...Object.fromEntries(["lastUplink", "lastAccepted", "lastRejected"].filter((key) => matches(diagnostics[key])).map((key) => [key, null])) });
  }
  if (env.TTN_MQTT_ENABLED !== "true") {
    update({});
    return { stop: () => {}, forgetDevice };
  }

  const applicationId = env.TTN_APPLICATION_ID?.trim();
  const apiKey = env.TTN_MQTT_API_KEY?.trim();
  const url = env.TTN_MQTT_URL?.trim();
  if (!applicationId || !/^[a-z0-9][a-z0-9-]*$/.test(applicationId) || !apiKey || !url)
    throw new Error("Configuração MQTT TTN incompleta: TTN_APPLICATION_ID, TTN_MQTT_API_KEY e TTN_MQTT_URL são obrigatórios");
  const endpoint = new URL(url);
  if (endpoint.protocol !== "mqtts:" || !endpoint.hostname || endpoint.username || endpoint.password ||
      (endpoint.pathname && endpoint.pathname !== "/") || endpoint.search || endpoint.hash)
    throw new Error("TTN_MQTT_URL deve usar mqtts:// sem credenciais no URL");

  const username = `${applicationId}@ttn`;
  const topic = `v3/${username}/devices/+/up`;
  update({ connection: "connecting" });
  const client = connect(url, {
    protocolVersion: 4,
    username,
    password: apiKey,
    reconnectPeriod: 5000,
    connectTimeout: 30000,
    clean: true,
    rejectUnauthorized: true,
    resubscribe: false,
  });
  let stopped = false;
  let connectionAttempt = 0;
  let uplinkSequence = 0;

  function reportUplink(uplink, status, reason = null, event = null) {
    if (stopped) return;
    const report = { ...uplink, status, reason,
      event_type: event?.event_type ?? null, event_id: event?.event_id ?? null };
    const { log } = diagnostics;
    const counts = { ...diagnostics.counts, received: uplinkSequence };
    if (status !== "processing") counts[status]++;
    const fields = { counts };
    const index = log.findIndex((entry) => entry.sequence === report.sequence);
    if (index >= 0) fields.log = log.with(index, report);
    else if (report.sequence > (log[0]?.sequence ?? 0)) fields.log = [report, ...log].slice(0, UPLINK_LOG_LIMIT);
    if ((diagnostics.lastUplink?.sequence ?? 0) <= report.sequence) fields.lastUplink = report;
    const outcome = status === "accepted" ? "lastAccepted" : status === "rejected" ? "lastRejected" : null;
    if (outcome && (diagnostics[outcome]?.sequence ?? 0) < report.sequence) fields[outcome] = report;
    update(fields);
  }

  client.on("connect", () => {
    if (stopped) return;
    const attempt = ++connectionAttempt;
    update({ connection: "subscribing", lastConnectedAt: new Date().toISOString(), issue: null });
    client.subscribe(topic, { qos: 0 }, (error, granted) => {
      if (stopped || attempt !== connectionAttempt) return;
      if (error || granted?.[0]?.qos !== 0) {
        update({ connection: "subscription-failed", issue: "subscription" });
        logger.error("Subscrição MQTT TTN falhou:", error?.message ?? "QoS 0 não autorizado pelo broker");
      } else {
        update({ connection: "subscribed", issue: null });
        logger.log("Subscrição MQTT TTN ativa para", applicationId);
      }
    });
  });
  client.on("close", () => {
    connectionAttempt++;
    if (!stopped) update({ connection: "disconnected" });
  });
  client.on("reconnect", () => {
    if (!stopped) update({ connection: "reconnecting" });
  });
  client.on("message", (receivedTopic, data) => {
    if (stopped) return;
    const parts = receivedTopic.split("/");
    if (parts.length !== 5 || parts[0] !== "v3" || parts[1] !== username ||
        parts[2] !== "devices" || !parts[3] || parts[4] !== "up") return;
    const ttnDeviceId = bindTtnDeviceSchema.shape.ttnDeviceId.safeParse(parts[3]);
    const uplink = {
      sequence: ++uplinkSequence, at: new Date().toISOString(),
      ttnDeviceId: ttnDeviceId.success ? ttnDeviceId.data : null,
      devEui: null, fPort: null,
    };
    let envelope;
    try {
      envelope = JSON.parse(data.toString("utf8"));
    } catch (error) {
      reportUplink(uplink, "rejected", "invalid-json");
      logger.error("Envelope MQTT TTN inválido:", error.message);
      return;
    }
    const ids = envelope?.end_device_ids;
    const devEui = devEuiSchema.safeParse(ids?.dev_eui);
    const fPort = envelope?.uplink_message?.f_port;
    uplink.devEui = devEui.success ? devEui.data : null;
    uplink.fPort = Number.isInteger(fPort) && fPort >= 0 && fPort <= 255 ? fPort : null;
    if (ids?.application_ids?.application_id !== applicationId || ids?.device_id !== parts[3])
      return reportUplink(uplink, "rejected", "identity-mismatch");
    if (uplink.fPort !== 3) return reportUplink(uplink, "rejected", "unsupported-fport");
    if (!devEui.success) return reportUplink(uplink, "rejected", "invalid-dev-eui");

    reportUplink(uplink, "processing");
    void Promise.resolve().then(() => ingest(envelope)).then(
      (result) => reportUplink(uplink, result?.duplicate ? "duplicate" : "accepted", null, result),
      (error) => {
        reportUplink(uplink, "rejected", error.ttnReason ?? "ingest-failed", error);
        logger.error("Uplink MQTT TTN rejeitado:", error.message);
      },
    );
  });
  client.on("error", (error) => {
    if (stopped) return;
    const issue = error.code === 4 || error.code === 5 ? "authorization"
      : ["ENOTFOUND", "EAI_AGAIN"].includes(error.code) ? "dns" : "connection";
    update({ issue });
    logger.error("Ligação MQTT TTN:", error.message);
  });
  return { forgetDevice, stop: () => {
    stopped = true;
    client.end(true);
  } };
}
