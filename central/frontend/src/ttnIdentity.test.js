import assert from "node:assert/strict";
import test from "node:test";
import { identityAction } from "./ttnIdentity.js";

test("identity rejection opens matching real device or registration with available DevEUI", () => {
  const devices = [{ id: "a", name: "Ana", source: "real", devEui: "70B3D57ED0001234", ttnDeviceId: "ana" }];
  assert.equal(identityAction({ reason: "identity-mismatch", devEui: "70b3-d57ed0001234" }, devices).deviceId, "a");
  assert.deepEqual(identityAction({ reason: "invalid-dev-eui", ttnDeviceId: "ana" }, devices),
    { deviceId: "a", devEui: "70B3D57ED0001234", label: "Editar identidade de Ana" });
  assert.deepEqual(identityAction({ reason: "unknown-device", devEui: "ABC" }, devices),
    { deviceId: null, devEui: "ABC", label: "Registar dispositivo real" });
  assert.equal(identityAction({ reason: "invalid-payload" }, devices), null);
});
