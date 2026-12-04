import assert from "node:assert/strict";
import test from "node:test";
import { validateTechnician } from "./technicianValidation.js";

test("reports every invalid technician field, not just the first", () => {
  assert.deepEqual(Object.keys(validateTechnician({ name: " ", email: "x", emailValid: false, password: "short", confirmation: "" })),
    ["name", "email", "password", "confirmation"]);
  assert.deepEqual(validateTechnician({ name: "Ana", email: "ana@example.org", emailValid: true, password: "secure-password", confirmation: "secure-password" }), {});
});
