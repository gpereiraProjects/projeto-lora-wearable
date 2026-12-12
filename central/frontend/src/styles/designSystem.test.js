import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const source = fileURLToPath(new URL("../", import.meta.url));
const files = readdirSync(source, { recursive: true }).filter((name) => /\.(css|js|jsx)$/.test(name) && !name.endsWith(".test.js"));
const content = new Map(files.map((name) => [name.split(/[\\/]/).at(-1), readFileSync(join(source, name), "utf8")]));
const css = content.get("design-v2.css");
const tokens = (block) => Object.fromEntries([...block.matchAll(/(--lg-[\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value.trim()]));
const dark = tokens(css.match(/:root\s*\{([^}]+)\}/s)[1]);
const light = { ...dark, ...tokens(css.match(/:root\[data-theme="light"\]\s*\{([^}]+)\}/s)[1]) };

function contrast(a, b) {
  const luminance = (hex) => {
    hex = hex.replace("#", "");
    if (hex.length === 3) hex = [...hex].map((x) => x + x).join("");
    const linear = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((x) => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    return linear.reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
  };
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + .05) / (low + .05);
}

test("v2 text, semantic states and disabled text retain AA contrast on panels and elevated menus in both themes", () => {
  for (const [theme, palette] of [["light", light], ["dark", dark]]) {
    for (const surface of ["--lg-panel", "--lg-raised", "--lg-canvas"]) {
      for (const text of ["--lg-ink", "--lg-secondary", "--lg-emergency", "--lg-warning", "--lg-confirmed"]) {
        assert.ok(contrast(palette[text], palette[surface]) >= 4.5, `${theme}: ${text} on ${surface}`);
      }
    }
    assert.ok(contrast(palette["--lg-on-action"], palette["--lg-action"]) >= 4.5, theme);
    assert.ok(contrast(palette["--lg-secondary"], palette["--lg-panel"]) >= 3, `${theme}: field border`);
  }
});

test("map labels, focus, pending candidates and emergency symbols retain contrast on the fixed cartographic surface", () => {
  for (const role of ["--lg-map-ink", "--lg-map-secondary", "--lg-map-warning", "--lg-map-emergency", "--lg-map-confirmed"]) {
    assert.ok(contrast(dark[role], dark["--lg-map-surface"]) >= 4.5, role);
  }
});

test("production source has no legacy theme variables, hardcoded colors outside the palette, or native select/date controls", () => {
  for (const [name, text] of content) {
    assert.doesNotMatch(text, /--(?:bg|panel|soft|line|text|sub|accent|operator-[\w-]+|alert-[\w-]+)\b/, name);
    if (name !== "design-v2.css") assert.doesNotMatch(text, /#[\da-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/, name);
    if (name.endsWith(".jsx")) assert.doesNotMatch(text, /<select\b|<input\b[^>]*type\s*=\s*["'](?:date|datetime-local)["']/, name);
  }
});

test("all referenced design variables are defined and operational CSS never declares text smaller than 12px", () => {
  const defined = new Set([...css.matchAll(/(--lg-[\w-]+)\s*:/g)].map((m) => m[1]));
  for (const [name, text] of content) {
    for (const [, token] of text.matchAll(/var\((--lg-[\w-]+)/g)) assert.ok(defined.has(token), `${name}: ${token}`);
    if (name.endsWith(".css")) {
      assert.doesNotMatch(text, /font-size:\s*(?:[0-9]|1[01])(?:\.\d+)?px\b|font:[^;{}]*\b(?:[0-9]|1[01])(?:\.\d+)?px\b/, name);
      assert.doesNotMatch(text, /transition:\s*all\b/, name);
    }
  }
});

test("only the declared active local fonts and their licenses remain", () => {
  const fonts = join(source, "..", "public", "fonts");
  const assets = readdirSync(fonts).filter((name) => /\.(woff2?|ttf|otf)$/.test(name)).sort();
  assert.deepEqual(assets, ["IBMPlexMono-Medium.woff2", "IBMPlexMono-Regular.woff2", "PlusJakartaSans-Variable.ttf"]);
  for (const font of assets) assert.ok(css.includes(`/fonts/${font}`), font);
  for (const license of ["IBM-Plex-OFL.txt", "Plus-Jakarta-Sans-OFL.txt"]) assert.ok(readFileSync(join(fonts, license), "utf8").includes("SIL OPEN FONT LICENSE"), license);
});
