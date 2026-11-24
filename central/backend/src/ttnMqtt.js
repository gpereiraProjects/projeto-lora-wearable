import mqtt from "mqtt";

export function startTtnMqtt({ ingest, env = process.env, connect = mqtt.connect, logger = console }) {
  if (env.TTN_MQTT_ENABLED !== "true") return { stop: () => {} };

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
  const client = connect(url, {
    protocolVersion: 4,
    username,
    password: apiKey,
    reconnectPeriod: 5000,
    connectTimeout: 30000,
    clean: true,
    rejectUnauthorized: true,
  });
  let stopped = false;
  client.on("connect", () => {
    if (stopped) return;
    client.subscribe(topic, { qos: 0 }, (error) => {
      if (error) logger.error("Subscrição MQTT TTN falhou:", error.message);
      else logger.log("Subscrição MQTT TTN ativa para", applicationId);
    });
  });
  client.on("message", (receivedTopic, data) => {
    const parts = receivedTopic.split("/");
    if (parts.length !== 5 || parts[0] !== "v3" || parts[1] !== username ||
        parts[2] !== "devices" || !parts[3] || parts[4] !== "up") return;
    let envelope;
    try {
      envelope = JSON.parse(data.toString("utf8"));
      if (envelope?.end_device_ids?.application_ids?.application_id !== applicationId ||
          envelope?.end_device_ids?.device_id !== parts[3] ||
          envelope?.uplink_message?.f_port !== 3) return;
    } catch (error) {
      logger.error("Envelope MQTT TTN inválido:", error.message);
      return;
    }
    void Promise.resolve().then(() => ingest(envelope)).catch((error) => {
      logger.error("Uplink MQTT TTN rejeitado:", error.message);
    });
  });
  client.on("error", (error) => logger.error("Ligação MQTT TTN:", error.message));
  return { stop: () => {
    stopped = true;
    client.end(true);
  } };
}
