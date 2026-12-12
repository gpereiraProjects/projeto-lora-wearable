import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join, sep, basename } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { inspectDroneConfiguration } from "../../scripts/launcher-drone.js";

const fakeHash = "1".repeat(64), fakeSecret = "test-only-token-never-print";
const config = `HOST=127.0.0.1\nPORT=3001\nSTORAGE=postgres\nTT_HTTPS_HOST=10.65.119.119\nTELLO_FLIGHT_ENABLED=false\nDRONE_EXECUTION_ENABLED=false\nDRONE_TT_TOKEN_SHA256=${fakeHash}\nTELLO_RELAY_TOKEN=${fakeSecret}\n`;
const interfaces = () => ({ wifi: [{ family: "IPv4", address: "10.65.119.119" }] });
function fixture(t, contents = config) {
  const root = mkdtempSync(join(tmpdir(), "guardian-launcher-test-"));
  t.after(() => {
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep) && basename(root).startsWith("guardian-launcher-test-"));
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(join(root, ".tt-tls"));
  writeFileSync(join(root, ".tt-tls/server.key"), "fixture-key");
  writeFileSync(join(root, ".tt-tls/server.pem"), "fixture-cert");
  writeFileSync(join(root, ".env"), contents);
  return root;
}

test("launcher detects local GPS configuration, default TLS paths/port and returns no secrets", t => {
  const result = inspectDroneConfiguration(fixture(t), interfaces);
  assert.equal(result.proxyReady, true); assert.equal(result.port, 3443);
  assert.equal(result.host, "10.65.119.119");
  assert.ok(result.environmentKeys.includes("TELLO_FLIGHT_ENABLED"));
  assert.ok(!JSON.stringify(result).includes(fakeSecret)); assert.ok(!JSON.stringify(result).includes(fakeHash));
});

test("missing hotspot, host, TLS or conflicting port disables only the proxy", t => {
  const root = fixture(t);
  assert.equal(inspectDroneConfiguration(root, () => ({})).proxyReady, false);
  writeFileSync(join(root, ".env"), config.replace("TT_HTTPS_HOST=10.65.119.119", "TT_HTTPS_HOST="));
  assert.match(inspectDroneConfiguration(root, interfaces).warnings.join(), /TT_HTTPS_HOST/);
  writeFileSync(join(root, ".env"), config + "TT_TLS_CERT=missing.pem\nTT_HTTPS_PORT=3001\n");
  const invalid = inspectDroneConfiguration(root, interfaces);
  assert.equal(invalid.enabled, true); assert.equal(invalid.proxyReady, false);
  assert.match(invalid.warnings.join(), /TT_TLS_CERT/); assert.match(invalid.warnings.join(), /conflito/);
});

test("launcher accepts configured port/absolute TLS paths and never rewrites flight values", t => {
  const root = fixture(t, config.replace("TELLO_FLIGHT_ENABLED=false", "TELLO_FLIGHT_ENABLED=true") + "TT_HTTPS_PORT=3444\n");
  const original = readFileSync(join(root, ".env"), "utf8");
  assert.equal(inspectDroneConfiguration(root, interfaces).port, 3444);
  assert.equal(readFileSync(join(root, ".env"), "utf8"), original);
  writeFileSync(join(root, ".env"), config + `TT_TLS_KEY="${join(root, ".tt-tls/server.key")}"\n`);
  assert.equal(inspectDroneConfiguration(root, interfaces).proxyReady, true);
});

test("invalid safety flags and overrides fail before startup; missing flags default closed", t => {
  for (const invalid of [config.replace("DRONE_EXECUTION_ENABLED=false", "DRONE_EXECUTION_ENABLED=1"),
    config + "DOTENV_CONFIG_OVERRIDE=true\n", config + "PORT=4000\n"]) {
    const root = fixture(t, invalid);
    assert.throws(() => inspectDroneConfiguration(root, interfaces));
  }
  const root = fixture(t); rmSync(join(root, ".env"));
  assert.throws(() => inspectDroneConfiguration(root, interfaces), /Criar central/);
});

test("PowerShell launcher parses and process cleanup/environment restoration work with mocked OS calls", { skip: process.platform !== "win32" }, () => {
  const launcher = fileURLToPath(new URL("../../../iniciar-dashboard.ps1", import.meta.url));
  const script = `
$ErrorActionPreference = 'Stop'
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile('${launcher.replaceAll("'", "''")}', [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw 'Launcher PowerShell syntax invalid' }
foreach ($name in @('Stop-OwnedProcessTree', 'Use-BackendEnvironment')) {
  $function = $ast.FindAll({param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name}, $true)[0]
  Invoke-Expression $function.Extent.Text
}
$script:killed = @()
$when = Get-Date
function Get-CimInstance { @([pscustomobject]@{ProcessId=99002;ParentProcessId=99001;CreationDate=$when}, [pscustomobject]@{ProcessId=99003;ParentProcessId=99002;CreationDate=$when}) }
function Get-Process { param($Id, $ErrorAction) $p = [pscustomobject]@{Id=$Id;StartTime=$when}; $p | Add-Member ScriptMethod WaitForExit {param($ms) $true}; $p }
function Stop-Process { param($InputObject, $ErrorAction) $script:killed += $InputObject.Id }
$root = [pscustomobject]@{Id=99001;HasExited=$false}
$root | Add-Member ScriptMethod Refresh {}
$root | Add-Member ScriptMethod WaitForExit {param($ms) $true}
Stop-OwnedProcessTree $root
if (($script:killed -join ',') -ne '99003,99002,99001') { throw 'Cleanup did not close descendants before npm parent' }
$savedEnvironment = @{}
$droneConfiguration = [pscustomobject]@{environmentKeys=@('TELLO_FLIGHT_ENABLED','DRONE_EXECUTION_ENABLED')}
$env:TELLO_FLIGHT_ENABLED = 'inherited-value'
$env:DRONE_EXECUTION_ENABLED = 'inherited-value'
$env:TELLO_LOCAL_PORT = 'inherited-value'
$env:TELLO_KEEPALIVE_COMMAND = 'inherited-value'
$env:TELLO_MOVE_STEP_CM = 'inherited-value'
Use-BackendEnvironment
if ($env:TELLO_FLIGHT_ENABLED -or $env:DRONE_EXECUTION_ENABLED) { throw 'Inherited flight environment was not cleared' }
if ($env:TELLO_LOCAL_PORT -or $env:TELLO_KEEPALIVE_COMMAND -or $env:TELLO_MOVE_STEP_CM) { throw 'Inherited Tello settings were not cleared' }
if ($savedEnvironment['TELLO_FLIGHT_ENABLED'] -ne 'inherited-value') { throw 'Environment was not saved for restoration' }
$droneConfiguration = [pscustomobject]@{environmentKeys=@()}
Use-BackendEnvironment
if ($env:TELLO_FLIGHT_ENABLED -ne 'false' -or $env:DRONE_EXECUTION_ENABLED -ne 'false') { throw 'Missing flight safeguards did not default closed' }
Write-Output 'Launcher parser and mocked lifecycle OK'
`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `try { ${script} } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }`], { encoding: "utf8", timeout: 15000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /mocked lifecycle OK/);
});

test("single env: missing safety flags are allowed, missing GPS credentials disable only HTTPS", t => {
  const root = fixture(t, "STORAGE=memory\nHOST=127.0.0.1\nPORT=3001\n");
  const result = inspectDroneConfiguration(root, interfaces);
  assert.equal(result.storage, "memory");
  assert.equal(result.proxyReady, false);
  assert.match(result.warnings.join(), /DRONE_TT_TOKEN_SHA256/);
});

test("old drone profile never selects configuration", t => {
  const root = fixture(t, "STORAGE=memory\n");
  // A stale local backup must never override the single .env contract.
  writeFileSync(join(root, ".env.drone-tt"), config);
  assert.equal(inspectDroneConfiguration(root, interfaces).storage, "memory");
  assert.equal(inspectDroneConfiguration(root, interfaces).proxyReady, false);
});
