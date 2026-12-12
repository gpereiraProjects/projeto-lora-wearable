import test from "node:test";
import assert from "node:assert/strict";
import { decodeTtnWearableUplink } from "./ttnUplink.js";
import { wearableEventSchema } from "./wearable.js";
import { enqueueResetNormal } from "./ttnDownlink.js";

function envelope(hex, port = 3) {
  return { end_device_ids: { dev_eui: "0011223344556677" },
    received_at: "2026-12-12T12:00:00.000Z",
    uplink_message: { f_port: port, frm_payload: Buffer.from(hex, "hex").toString("base64") } };
}

test("fixed v1 binary vectors retain all five event codes and schema semantics", () => {
  const vectors = [
    ["010100000000002a00000000000000000000000000000000", "manual_sos", 42],
    ["010201000000002a00000000000000000000000000000000", "automatic_alarm", 42],
    ["010300000000002a00000000000000000000000000000003", "cancelled", 42],
    ["010400000000000000000000000000000000000000000000", "heartbeat", null],
    ["010500000000002a00000000000000000000000000000000", "reset_normal", 42],
  ];
  for (const [hex, type, id] of vectors) {
    const decoded = { ...decodeTtnWearableUplink(envelope(hex)), deviceId: "A" };
    assert.equal(decoded.payload_version, 1);
    assert.equal(decoded.event_type, type);
    assert.equal(decoded.event_id, id);
    assert.equal(decoded.manual_sos, type === "manual_sos");
    assert.equal(decoded.cancel_elapsed_s, type === "cancelled" ? 3 : null);
    assert.equal(wearableEventSchema.safeParse(decoded).success, true);
  }
});

test("binary contract still rejects incorrect port, version, size and event code", () => {
  const valid = "010100000000002a00000000000000000000000000000000";
  assert.throws(() => decodeTtnWearableUplink(envelope(valid, 4)));
  for (const hex of ["02" + valid.slice(2), valid.slice(0, -2), "0106" + valid.slice(4)])
    assert.throws(() => decodeTtnWearableUplink(envelope(hex)));
});

test("RESET_NORMAL retains exact ASCII bytes and unconfirmed FPort 4 envelope", async t => {
  const keys = ["TTN_APPLICATION_ID", "TTN_API_KEY", "TTN_BASE_URL"];
  const previous = keys.map(key => process.env[key]);
  t.after(() => keys.forEach((key, i) => {
    if (previous[i] === undefined) delete process.env[key]; else process.env[key] = previous[i];
  }));
  process.env.TTN_APPLICATION_ID = "test-app";
  process.env.TTN_API_KEY = "test-only-placeholder";
  process.env.TTN_BASE_URL = "https://example.invalid";
  let body;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    body = JSON.parse(options.body); return { ok: true };
  });
  await enqueueResetNormal("wearable", "request-id");
  assert.equal(body.downlinks[0].f_port, 4);
  assert.equal(body.downlinks[0].confirmed, false);
  assert.equal(Buffer.from(body.downlinks[0].frm_payload, "base64").toString("hex"), "52455345545f4e4f524d414c");
});
