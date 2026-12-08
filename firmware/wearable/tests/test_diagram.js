const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(require('node:path').join(__dirname, '../diagrams/escalonamento_wearable.html'), 'utf8');
const elementos = new Map();
for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) elementos.set(id, {
  textContent: '', attrs: {}, eventos: {},
  setAttribute(k, v) { this.attrs[k] = v; },
  addEventListener(k, fn) { this.eventos[k] = fn; }
});
const document = { getElementById(id) { assert(elementos.has(id), id); return elementos.get(id); } };
vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], { document });
assert.match(elementos.get('perfil').textContent, /60000/);
elementos.get('prod').eventos.click();
assert.match(elementos.get('perfil').textContent, /300000/);
elementos.get('emergencia').eventos.click();
assert.match(elementos.get('acc').textContent, /Bloqueado/);
assert.match(elementos.get('ml').textContent, /Bloqueado/);
assert.match(elementos.get('radio').textContent, /20 ms/);
assert.match(html, /6144/);
assert.match(html, /700 ms entre libertacoes/);
assert.match(html, /FallML/);
elementos.get('normal').eventos.click();
assert.match(elementos.get('ml').textContent, /janela 200/);
assert.match(elementos.get('ml').textContent, /sem alarmes ML/);
console.log('Diagrama: perfis, estados e interatividade OK');
