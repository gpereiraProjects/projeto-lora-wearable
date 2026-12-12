import assert from "node:assert/strict";
import test from "node:test";
import {
  createTelloController, initialTelloState, telloAvailability, telloCommands,
  telloGpsView, telloShortcut, validMissionLocation, telloTelemetryView, telloVideoState,
} from "./telloControl.js";

const ready = { enabled: true, configured: true, connected: true, flightEnabled: true, lastError: null,
  batteryPercent: 75, batteryFresh: true, serverTime: 1000, batteryUpdatedAt: 1000 };

test("video states distinguish connection, loading, live frames and signal loss", () => {
  assert.equal(telloVideoState(null, false, false), "A aguardar ligação");
  assert.equal(telloVideoState({ enabled: true, running: true, signal: "loading" }, true, false), "A carregar stream");
  assert.equal(telloVideoState({ enabled: true, running: true, signal: "live" }, true, false), "Vídeo em direto");
  assert.equal(telloVideoState({ enabled: true, running: true, signal: "no_signal" }, true, false), "Sem sinal / Drone desligado");
  assert.equal(telloVideoState({ enabled: true, running: true, signal: "live" }, true, true), "Sem sinal / Drone desligado");
  assert.equal(telloVideoState({ enabled: true, running: true, signal: "live" }, false, false), "Sem sinal / Drone desligado");
});
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function harness(t, options = {}) {
  let now = 1000, nextTimer = 0;
  const calls = [], timers = new Map(), updates = [];
  const controller = createTelloController({
    timeoutMs: 10000,
    request(path, body, { signal }) {
      return new Promise((resolve, reject) => calls.push({ path, body, signal, resolve, reject }));
    },
    onChange: (view) => updates.push(view), clock: () => now,
    schedule(fn, delay) { const id = ++nextTimer; timers.set(id, { fn, at: now + delay }); return id; },
    cancel(id) { timers.delete(id); },
    ...options,
  });
  t.after(() => controller.dispose());
  return {
    controller, calls, updates, timers,
    async advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) if (timer.at <= now && timers.delete(id)) timer.fn();
      await flush();
    },
    async connect(status = ready) {
      const request = controller.refresh();
      calls.at(-1).resolve(status);
      await request;
    },
    available: () => telloAvailability(controller.getSnapshot(), now),
  };
}

test("all eleven manual commands keep their endpoint and exact confirmation contract", async (t) => {
  const h = harness(t);
  await h.connect();
  assert.equal(telloCommands.length, 11);
  for (const [action] of telloCommands) {
    const pending = h.controller.execute(action), call = h.calls.at(-1);
    assert.equal(call.path, "tello/command");
    assert.deepEqual(call.body, { action, confirmation: `COMANDAR TELLO ${action}` });
    assert.equal(h.controller.getSnapshot().pending, action);
    call.resolve({ ...ready, lastCommand: { state: "acked", action } });
    assert.equal(await pending, true);
  }
});

test("pending commands reject repeated clicks, other commands, diagnostics and polling before any React render", async (t) => {
  const h = harness(t);
  await h.connect();
  const command = h.controller.execute("takeoff");
  const count = h.calls.length;
  assert.equal(await h.controller.execute("takeoff"), false);
  assert.equal(h.available().recoveryEnabled, true);
  assert.equal(await h.controller.execute("probe"), false);
  assert.equal(await h.controller.refresh(), false);
  assert.equal(h.available().enabled, false);
  await h.advance(3000);
  assert.equal(h.calls.length, count);
  h.calls.at(-1).resolve(ready);
  assert.equal(await command, true);
  assert.equal(h.controller.getSnapshot().pending, null);
  assert.equal(h.available().enabled, true);
});

test("direction and rotation cannot overlap while a movement is pending", async t => {
  const h = harness(t); await h.connect();
  const first = h.controller.execute("forward"), count = h.calls.length;
  assert.equal(await h.controller.execute("cw_45"), false);
  assert.equal(await h.controller.execute("left"), false);
  assert.equal(h.calls.length, count);
  h.calls.at(-1).resolve(ready); assert.equal(await first, true);
});

test("a pending diagnostic holds the same lock and uses the existing probe endpoint", async (t) => {
  const h = harness(t);
  await h.connect();
  const diagnostic = h.controller.execute("probe"), call = h.calls.at(-1);
  assert.equal(call.path, "tello/probe");
  assert.deepEqual(call.body, {});
  assert.equal(await h.controller.execute("probe"), false);
  assert.equal(h.available().recoveryEnabled, true);
  call.resolve(ready);
  assert.equal(await diagnostic, true);
  assert.match(h.controller.getSnapshot().feedback, /Handshake SDK confirmado/);
});

test("polling never overlaps and an aborted late response cannot overwrite a diagnostic result", async (t) => {
  const h = harness(t);
  await h.connect();
  const poll = h.controller.refresh(), old = h.calls.at(-1);
  assert.equal(await h.controller.refresh(), false);
  const probe = h.controller.execute("probe"), current = h.calls.at(-1);
  assert.equal(old.signal.aborted, true);
  current.resolve({ ...ready, batteryPercent: 90 });
  await probe;
  old.resolve({ ...ready, batteryPercent: 1 }); // Transport deliberately ignores AbortSignal.
  await poll;
  assert.equal(h.controller.getSnapshot().status.batteryPercent, 90);
  assert.equal(h.controller.getSnapshot().phase, "fresh");
  await h.advance(3000);
  assert.equal(h.calls.at(-1).path, "tello/status");
});

test("failed updates preserve last readings as stale and block commands until a successful update", async (t) => {
  const h = harness(t);
  await h.connect();
  const poll = h.controller.refresh();
  h.calls.at(-1).reject(new Error("Sem ligação à central"));
  await poll;
  assert.equal(h.controller.getSnapshot().phase, "error");
  assert.match(h.controller.getSnapshot().error, /Sem ligação/);
  assert.equal(h.controller.getSnapshot().status.batteryPercent, 75);
  assert.deepEqual(h.available(), { fresh: false, connected: false, enabled: false, recoveryEnabled: true });
  assert.equal(await h.controller.execute("takeoff"), false);
  await h.connect();
  assert.equal(h.available().enabled, true);
  assert.equal(h.controller.getSnapshot().error, "");
});

test("configuration alone, disconnected status, stale responses and gateway errors never enable commands", () => {
  const view = { ...initialTelloState, phase: "fresh", updatedAt: 1000, status: ready };
  assert.equal(telloAvailability(view, 1000).enabled, true);
  for (const status of [{ ...ready, connected: false }, { ...ready, flightEnabled: false }, { ...ready, lastError: "Sem resposta" }]) {
    assert.equal(telloAvailability({ ...view, status }, 1000).enabled, false);
  }
  assert.equal(telloAvailability(view, 7001).enabled, false);
  assert.equal(telloAvailability({ ...view, phase: "error" }, 1000).enabled, false);
});

test("confirmation is revalidated at submission time, including expiry while the dialog is open", async (t) => {
  const h = harness(t);
  await h.connect();
  await h.advance(6001); // Starts a poll, but it has not returned a fresh status.
  const count = h.calls.length;
  assert.equal(await h.controller.execute("takeoff"), false);
  assert.equal(h.calls.length, count);
});

test("command failures release loading, mark status stale and never automatically retry the command", async (t) => {
  const h = harness(t);
  await h.connect();
  const command = h.controller.execute("forward");
  h.calls.at(-1).reject(new Error("Gateway indisponível"));
  assert.equal(await command, false);
  assert.equal(h.controller.getSnapshot().pending, null);
  assert.equal(h.available().enabled, false);
  assert.match(h.controller.getSnapshot().feedback, /Resultado do comando não confirmado/);
  await h.advance(3000);
  assert.equal(h.calls.at(-1).path, "tello/status");
  assert.equal(h.calls.filter((call) => call.path === "tello/command").length, 1);
});

test("a low battery rejection is shown as a controlled failure without inventing uncertainty", async t => {
  const h = harness(t); await h.connect();
  const pending = h.controller.execute("takeoff");
  h.calls.at(-1).reject(Object.assign(new Error("Bateria fraca para descolar (< 20%): 19%"), { status: 400 }));
  assert.equal(await pending, false);
  assert.match(h.controller.getSnapshot().error, /Bateria fraca para descolar/);
  assert.match(h.controller.getSnapshot().feedback, /Comando não concluído/);
  assert.notEqual(h.controller.getSnapshot().status.uncertain, true);
});

test("HTTP-successful diagnostics with gateway errors do not claim a confirmed connection", async (t) => {
  const h = harness(t);
  const diagnostic = h.controller.execute("probe");
  h.calls.at(-1).resolve({ ...ready, lastError: "Tello sem resposta" });
  assert.equal(await diagnostic, false);
  assert.equal(h.available().enabled, false);
  assert.match(h.controller.getSnapshot().feedback, /não confirmou/);
});

test("hung requests time out, abort and release loading without leaving an enabled stale gateway", async (t) => {
  const h = harness(t);
  await h.connect();
  const command = h.controller.execute("land"), call = h.calls.at(-1);
  await h.advance(10000);
  assert.equal(await command, false);
  assert.equal(call.signal.aborted, true);
  assert.equal(h.controller.getSnapshot().pending, null);
  assert.equal(h.available().enabled, false);
  assert.match(h.controller.getSnapshot().error, /não respondeu a tempo/);
});

test("unmount aborts outstanding work and late transport responses cannot publish state", async (t) => {
  const h = harness(t);
  const poll = h.controller.refresh(), call = h.calls.at(-1);
  const count = h.updates.length;
  h.controller.dispose();
  assert.equal(call.signal.aborted, true);
  call.resolve(ready);
  await poll;
  assert.equal(h.updates.length, count);
  assert.equal(h.timers.size, 0);
  assert.equal(await h.controller.execute("probe"), false);
});

test("an unresponsive status poll times out and exposes an error instead of an indefinitely loading gateway", async (t) => {
  const h = harness(t);
  const poll = h.controller.refresh(), call = h.calls.at(-1);
  await h.advance(10000);
  await poll;
  assert.equal(call.signal.aborted, true);
  assert.equal(h.controller.getSnapshot().updating, false);
  assert.equal(h.controller.getSnapshot().phase, "error");
  assert.equal(h.available().enabled, false);
});

const context = { inConsole: true, enabled: true, busy: false, modalOpen: false };
test("disabled gateway never reports successful diagnostics or enables controls", async t => {
  const h = harness(t);
  const probe = h.controller.execute("probe");
  h.calls.at(-1).resolve({ enabled: false, configured: false, connected: false, lastError: null,
    disabledReason: "Gateway Tello desativado no backend (TELLO_ENABLED=false)." });
  assert.equal(await probe, false);
  assert.match(h.controller.getSnapshot().feedback, /desativado no backend/);
  assert.doesNotMatch(h.controller.getSnapshot().feedback, /concluído|confirmado/);
  assert.equal(h.available().enabled, false);
  assert.equal(telloAvailability({ ...initialTelloState, phase: "fresh", updatedAt: 1000,
    status: { ...ready, enabled: false } }, 1000).enabled, false);
});

test("battery and UDP state age independently and expire locally between polls", () => {
  const status = { enabled: true, configured: true, serverTime: 10000, connected: true,
    batteryFresh: true, stateFresh: true, stateListening: true, batteryUpdatedAt: 6000, lastStateAt: 9000 };
  assert.equal(telloTelemetryView(status, 1000).batteryFresh, true);
  assert.equal(telloTelemetryView(status, 1001).batteryFresh, false);
  assert.equal(telloTelemetryView(status, 1001).stateFresh, true);
  assert.equal(telloTelemetryView(status, 4001).stateFresh, false);
  assert.equal(telloTelemetryView(status, 0, false).stateFresh, false);
  assert.equal(telloTelemetryView({ ...status, enabled: false }).batteryFresh, false);
  assert.equal(telloTelemetryView({ ...status, stateFresh: false }).stateFresh, false);
  assert.equal(telloTelemetryView({ ...status, batteryUpdatedAt: null }).batteryAgeMs, null);
  assert.equal(telloTelemetryView({ ...status, lastStateAt: 20000 }).stateFresh, false);
});

test("direction and rotation shortcuts resolve only in the enabled console", () => {
  for (const [key, action] of Object.entries({ ArrowUp: "forward", ArrowDown: "back", ArrowLeft: "left", ArrowRight: "right", w: "up", s: "down", q: "ccw_45", Q: "ccw_45", e: "cw_45", E: "cw_45", " ": "stop", l: "land" })) {
    assert.equal(telloShortcut({ key }, context), action);
    assert.equal(telloShortcut({ key }, { ...context, inConsole: false }), null);
  }
  for (const flag of ["busy", "modalOpen"]) assert.equal(telloShortcut({ key: "w" }, { ...context, [flag]: true }), null);
  assert.equal(telloShortcut({ key: "w" }, { ...context, enabled: false }), null);
});

test("shortcuts leave modifiers, repeated/composing keys, editable descendants and custom controls alone", () => {
  for (const flag of ["ctrlKey", "altKey", "metaKey", "repeat", "isComposing", "defaultPrevented"]) {
    assert.equal(telloShortcut({ key: "q", [flag]: true }, context), null);
  }
  for (const selector of ["input", "textarea", "button", '[contenteditable]:not([contenteditable="false"])', '[role="combobox"]', '[role="listbox"]', "dialog"]) {
    const target = { closest: (query) => query.includes(selector) ? {} : null };
    assert.equal(telloShortcut({ key: "ArrowDown", target }, context), null);
  }
  assert.equal(telloShortcut({ key: "w", target: { isContentEditable: true } }, context), null);
});

test("mission GPS uses the shared fix/age/connection criteria and rejects invalid map coordinates", () => {
  const d = { serverTime: "2026-12-06T12:00:00Z", lastSeen: "2026-12-06T12:00:00Z",
    latest: { fix: true, fixAgeMs: 100 }, lastPosition: { latitude: 39.55, longitude: -8 } };
  assert.equal(telloGpsView(d, 2000, true).fresh, true);
  assert.equal(telloGpsView(d, 6000, true).fresh, false);
  assert.equal(telloGpsView(d, 0, false).fresh, false);
  assert.equal(telloGpsView({ ...d, latest: { fix: false } }, 0, true).fresh, false);
  assert.equal(telloGpsView(d, 6000, true).position, d.lastPosition);
  for (const location of [null, {}, { latitude: NaN, longitude: 0 }, { latitude: 91, longitude: 0 }, { latitude: 0, longitude: 181 }]) {
    assert.equal(validMissionLocation(location), false);
    assert.equal(telloGpsView({ ...d, lastPosition: location }, 0, true).position, null);
  }
});

test("land preempts the browser wait for movement and late results cannot overwrite recovery", async t => {
  const h = harness(t); await h.connect();
  const moving = h.controller.execute("forward"), old = h.calls.at(-1);
  assert.equal(h.available().enabled, false); assert.equal(h.available().recoveryEnabled, true);
  const recovering = h.controller.execute("land"), current = h.calls.at(-1);
  assert.equal(old.signal.aborted, true);
  assert.deepEqual(current.body, { action: "land", confirmation: "COMANDAR TELLO land" });
  assert.equal(await h.controller.execute("land"), false);
  assert.equal(await moving, false);
  current.resolve({ ...ready, connected: false, uncertain: true, lastError: "ACK anterior perdido",
    lastCommand: { state: "acked", action: "land" } });
  assert.equal(await recovering, true);
  assert.equal(h.available().enabled, false); assert.equal(h.available().recoveryEnabled, true);
  old.resolve(ready); await flush();
  assert.equal(h.controller.getSnapshot().status.lastCommand.action, "land");
  assert.match(h.controller.getSnapshot().feedback, /Recuperação aceite/);
  assert.equal(h.calls.filter(call => call.path === "tello/command").length, 2);
});

test("recovery is independent of fresh SDK/battery/status; uncertainty blocks normal commands until diagnostic", async t => {
  const h = harness(t);
  await h.connect({ ...ready, connected: false, batteryFresh: false, uncertain: true,
    lastCommand: { state: "uncertain", action: "forward" } });
  const count = h.calls.length;
  assert.equal(await h.controller.execute("takeoff"), false);
  assert.equal(await h.controller.execute("up"), false);
  assert.equal(h.calls.length, count);
  await h.advance(16000);
  assert.equal(h.available().recoveryEnabled, true);
  const stop = h.controller.execute("stop");
  h.calls.at(-1).resolve({ ...ready, connected: false, uncertain: true, lastCommand: { action: "stop", state: "acked" } });
  assert.equal(await stop, true);
  assert.equal(h.available().enabled, false);
  const probe = h.controller.execute("probe"); h.calls.at(-1).resolve(ready); await probe;
  assert.equal(h.available().enabled, true);
  for (const status of [{ ...ready, flightEnabled: false }, { ...ready, enabled: false }])
    assert.equal(telloAvailability({ ...initialTelloState, status, phase: "error" }, 1000).recoveryEnabled, false);
  const staleBattery = telloAvailability({ ...initialTelloState, status: ready, phase: "fresh", updatedAt: 1000 }, 6001);
  assert.equal(staleBattery.enabled, false); assert.equal(staleBattery.recoveryEnabled, true);
});

test("recovery shortcuts remain available during movement while retaining modal/editable/modifier protections", () => {
  const recovering = { ...context, enabled: false, recoveryEnabled: true, busy: true };
  assert.equal(telloShortcut({ key: " " }, recovering), "stop");
  assert.equal(telloShortcut({ key: "l" }, recovering), "land");
  assert.equal(telloShortcut({ key: "w" }, recovering), null);
  assert.equal(telloShortcut({ key: "l" }, { ...recovering, modalOpen: true }), null);
  assert.equal(telloShortcut({ key: "l", ctrlKey: true }, recovering), null);
  assert.equal(telloShortcut({ key: "l", target: { closest: () => ({}) } }, recovering), null);
});

test("long flight ACKs fit inside the client deadline without retries", async t => {
  const h = harness(t, { timeoutMs: 25000 }); await h.connect();
  const takingOff = h.controller.execute("takeoff"), call = h.calls.at(-1);
  await h.advance(12000); assert.equal(call.signal.aborted, false);
  call.resolve({ ...ready, lastCommand: { state: "acked", action: "takeoff" } });
  assert.equal(await takingOff, true);
  assert.equal(h.calls.filter(call => call.path === "tello/command").length, 1);
});
