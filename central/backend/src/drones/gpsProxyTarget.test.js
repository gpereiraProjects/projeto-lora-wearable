import test from "node:test";
import assert from "node:assert/strict";
import { gpsProxyTarget } from "./gpsProxyTarget.js";

test("GPS proxy defaults, explicit target precedence and HOST/PORT fallback", () => {
  assert.deepEqual(gpsProxyTarget({}), { hostname: "127.0.0.1", port: 3001 });
  assert.deepEqual(gpsProxyTarget({ HOST: "192.168.1.5", PORT: "3100" }), { hostname: "192.168.1.5", port: 3100 });
  assert.deepEqual(gpsProxyTarget({ HOST: "0.0.0.0", PORT: "3200" }), { hostname: "127.0.0.1", port: 3200 });
  assert.deepEqual(gpsProxyTarget({ API_PROXY_TARGET: "http://localhost:3300", HOST: "other", PORT: "1" }), { hostname: "localhost", port: 3300 });
  assert.deepEqual(gpsProxyTarget({ HOST: "::1" }), { hostname: "::1", port: 3001 });
  for (const target of ["https://localhost", "http://u:p@localhost", "http://localhost/api", "http://localhost/?secret=x"])
    assert.throws(() => gpsProxyTarget({ API_PROXY_TARGET: target }));
});
