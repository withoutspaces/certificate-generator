const test = require('node:test');
const assert = require('node:assert');
const { caixaLogo } = require('../lib/certificado');

test('logo padrão: centro, 60pt, empurra o texto como antes', () => {
  assert.deepStrictEqual(caixaLogo({}, 842), { x: 381, y: 50, w: 80, h: 60, avanco: 55 });
});
test('logo no canto também empurra o texto', () => {
  const c = caixaLogo({ logo_posicao: 'direita', logo_tamanho: 90 }, 842);
  assert.deepStrictEqual([c.x, c.w, c.avanco], [672, 120, 85]);
  assert.strictEqual(caixaLogo({ logo_posicao: 'esquerda' }, 842).x, 50);
});
test('tamanho fora do limite é ajustado', () => {
  assert.strictEqual(caixaLogo({ logo_tamanho: 999 }, 842).h, 150);
  assert.strictEqual(caixaLogo({ logo_tamanho: 'x' }, 842).h, 60);
});
test('logo larga empurra o texto só pela altura real', () => {
  const c = caixaLogo({ logo_tamanho: 60 }, 842, 4); // 4:1, cabe em 80 de largura
  assert.deepStrictEqual([c.w, c.h, c.avanco], [80, 20, 15]);
});
