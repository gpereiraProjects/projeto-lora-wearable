import { CustomSelect } from "./CustomSelect.jsx";
import { useState } from "react";
export function DeviceRegistration({ send, busy }) {
  const [source, setSource] = useState("real");
  return (
    <form
      className="device-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget,
          data = new FormData(form),
          devEui = String(data.get("devEui") ?? "").trim();
        const body = {
          id: String(data.get("id")),
          name: String(data.get("name")),
          source,
          ...(source === "real" ? { devEui } : {}),
        };
        if (await send("devices", body)) form.reset();
      }}
    >
      <input
        name="id"
        aria-label="ID interno do protótipo"
        placeholder="ID interno · ex. PROTO-01"
        required
        pattern="[a-zA-Z0-9-]{1,64}"
      />
      <input
        name="name"
        aria-label="Nome do protótipo"
        placeholder="Nome do protótipo"
        required
        maxLength={80}
      />
      <CustomSelect
        aria-label="Origem"
        value={source}
        onChange={(e) => setSource(e.target.value)}
      >
        <option value="real">Real · LoRaWAN</option>
        <option value="simulated">Simulado</option>
      </CustomSelect>
      {source === "real" && (
        <input
          name="devEui"
          aria-label="DevEUI do novo protótipo"
          placeholder="DevEUI · 16 caracteres hexadecimais"
          required
          maxLength={23}
        />
      )}
      <button disabled={busy}>Registar protótipo</button>
    </form>
  );
}
export function DeviceIdentity({ device, send, busy }) {
  const [draft, setDraft] = useState("");
  if (device.source === "simulated")
    return <small>Identidade simulada · sem DevEUI real</small>;
  return (
    <div className="device-identity" onClick={(e) => e.stopPropagation()}>
      <strong>{device.devEui ?? "DevEUI por associar"}</strong>
      <small>
        {device.devEui
          ? "Associado ao servidor LoRaWAN"
          : "Não recebe telemetria real enquanto não for associado"}
      </small>
      {device.latest?.radio && (
        <small>
          Último emissor: {device.latest.radio.devEui}
          <br />
          {device.latest.radio.network}
          {device.latest.radio.fCnt != null
            ? " · FCnt " + device.latest.radio.fCnt
            : ""}
          {device.latest.radio.fPort != null
            ? " · Porta " + device.latest.radio.fPort
            : ""}
        </small>
      )}
      <form
        className="actions"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await send("devices/" + device.id + "/identity", { devEui: draft })
          )
            setDraft("");
        }}
      >
        <input
          aria-label={"DevEUI de " + device.id}
          placeholder="DevEUI do protótipo"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          required
          maxLength={23}
        />
        <button disabled={busy || !draft.trim()}>
          {device.devEui ? "Alterar DevEUI" : "Associar DevEUI"}
        </button>
      </form>
      {!!device.identityHistory?.length && (
        <details>
          <summary>Histórico de associação</summary>
          {device.identityHistory.map((h, i) => (
            <small key={i}>
              {h.devEui} · {new Date(h.at).toLocaleString("pt-PT")} ·{" "}
              {h.operator}
            </small>
          ))}
        </details>
      )}
    </div>
  );
}
export function TechnicianDevice({
  technician,
  technicians,
  devices,
  send,
  busy,
}) {
  return (
    <form
      className="actions"
      onSubmit={async (e) => {
        e.preventDefault();
        const value = new FormData(e.currentTarget).get("deviceId");
        await send("technicians/" + technician.id + "/device", {
          deviceId: value || null,
        });
      }}
    >
      <CustomSelect
        key={technician.deviceId ?? "none"}
        name="deviceId"
        aria-label={"Dispositivo de " + technician.name}
        defaultValue={technician.deviceId ?? ""}
      >
        <option value="">Sem dispositivo</option>
        {devices.map((d) => (
          <option
            key={d.id}
            value={d.id}
            disabled={technicians.some(
              (t) => t.id !== technician.id && t.deviceId === d.id,
            )}
          >
            {d.id} · {d.name}
          </option>
        ))}
      </CustomSelect>
      <button disabled={busy}>Guardar associação</button>
    </form>
  );
}
