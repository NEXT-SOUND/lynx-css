import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';

const { toLynxCss } = createRequire(import.meta.url)('../src/lynx-css.cjs');

const PHONE = { viewport: { width: 402, height: 874 }, contentWidth: 370 };
const convert = (source, options = {}) => toLynxCss(source, { ...PHONE, ...options });
const rulesFor = (css, name) => css.split('\n').filter((line) => line.startsWith(`.${name}{`) || line.startsWith(`.${name}>`) || line.startsWith(`.${name}.`));

describe('toLynxCss', () => {
  test('writes token values into the rules that use them', () => {
    assert.deepEqual(rulesFor(convert(':root{--a:red} .x{color:var(--a)}').css, 'x'), ['.x{color:red}']);
  });

  test('turns rem into pixels on a 16px root', () => {
    assert.deepEqual(rulesFor(convert('.m{margin:2.5rem}').css, 'm'), ['.m{margin:40px}']);
  });

  test('lays an equal-column grid out as wrapping rows of equal cells', () => {
    const lines = rulesFor(convert('.g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}').css, 'g');
    assert.ok(lines.includes('.g{display:flex;flex-direction:row;flex-wrap:wrap;--grid-columns:2}'));
    assert.ok(lines.some((line) => line.startsWith('.g>*{width:calc((100% - var(--grid-gap, 0px) * 1) / 2')));
    assert.ok(lines.includes('.g.g{--grid-gap:8px}'));
  });

  test('divides the content width into auto-filled columns', () => {
    const lines = rulesFor(convert('.a{display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr))}').css, 'a');
    assert.ok(lines.some((line) => line.includes('--grid-columns:3')));
  });

  test('leaves screen-sized values to the app, which knows the screen and the safe area', () => {
    const { computed } = convert('.p{padding-top:env(safe-area-inset-top)} .h{height:50vh}');
    assert.deepEqual(computed.p, [['padding-top', 'var(--safe-area-top)']]);
    assert.deepEqual(computed.h, [['height', 'calc(var(--screen-height) * 0.5)']]);
  });

  test('leaves a container length for the element layer, which knows the box an element is in', () => {
    const { css, computed } = convert('.phone{position:absolute;left:26cqw;width:44cqw}');
    assert.deepEqual(Object.fromEntries(computed.phone), { left: '26cqw', width: '44cqw' });
    assert.deepEqual(rulesFor(css, 'phone'), ['.phone{position:absolute}']);
  });

  test('names the classes that make a container', () => {
    assert.deepEqual(convert('.card{container-type:size} .row{container-type:inline-size} .plain{container-type:normal}').containers, ['card', 'row']);
  });

  test('takes a container as the phone where a rule reaches more than one class', () => {
    assert.ok(convert('.a .b{width:50cqw}').css.split('\n').includes('.a .b{width:50vw}'));
  });

  test('answers media queries for the given phone', () => {
    const { css } = convert('@media (width >= 768px){.t{color:red}} @media (width < 768px){.p{color:red}}');
    assert.deepEqual(rulesFor(css, 't'), []);
    assert.deepEqual(rulesFor(css, 'p'), ['.p{color:red}']);
  });

  test('keeps the rules of an attribute the app always has, without its condition', () => {
    const { css } = convert('[data-glass] .x{color:red}', { alwaysMatching: ['data-glass'] });
    assert.ok(css.split('\n').includes('.x{color:red}'));
  });

  test('answers the dark variant with a .dark ancestor', () => {
    const variant = ':where(.dark, .dark *)';
    const { css } = convert(`.y${variant}{color:blue}`, { darkVariant: variant });
    assert.ok(css.split('\n').some((line) => line.startsWith('.dark .y{')));
  });

  test('keeps only the selectors usedClasses accepts', () => {
    const { css } = convert('.kept{color:red} .gone{color:red}', { usedClasses: (selector) => selector.includes('kept') });
    assert.deepEqual(rulesFor(css, 'gone'), []);
    assert.deepEqual(rulesFor(css, 'kept'), ['.kept{color:red}']);
  });
});

test("isolation makes a layer of its own through a transform, which a rule's own transform already does", () => {
  const { css } = convert(".a{isolation:isolate}.b{isolation:isolate;transform:rotate(7deg)}.c{isolation:auto}");
  assert.match(css, /\.a\{transform:translateZ\(0px\)\}/);
  assert.match(css, /\.b\{transform:rotate\(7deg\)\}/);
  assert.doesNotMatch(css, /\.c\{/);
});

test("a gradient's parts go to the element layer, which chains them into the image, and none is handed on", () => {
  const source = '@property --tw-gradient-from{syntax:"<color>";inherits:false;initial-value:#0000}.bg-linear-to-t{--tw-gradient-position:to top in oklab;background-image:linear-gradient(var(--tw-gradient-stops))}.from-a{--tw-gradient-from:#000;--tw-gradient-stops:var(--tw-gradient-from) 0%,#0000 100%}';
  const { css, computed, variables, uninherited } = convert(source);
  assert.deepEqual(computed["bg-linear-to-t"], [["background-image", "linear-gradient(var(--tw-gradient-stops))"]]);
  assert.equal(variables["bg-linear-to-t"][0]["--tw-gradient-position"], "to top");
  assert.equal(variables["from-a"][0]["--tw-gradient-from"], "#000");
  assert.doesNotMatch(css, /tw-gradient/);
  assert.deepEqual(uninherited, ["--tw-gradient-from"]);
});
