import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { drawableMarkup, strictMarkup, svgMarkup } from '../src/svg-markup.ts';

describe('drawableMarkup', () => {
  test('writes the stops of a linked gradient into the gradient that links to it', () => {
    const markup = '<svg><defs><linearGradient id="a"><stop offset="0" stop-color="#f00"/></linearGradient>'
      + '<radialGradient xlink:href="#a" id="m" r="4"/></defs><path fill="url(#m)"/></svg>';
    assert.equal(drawableMarkup(markup), '<svg><defs><linearGradient id="a"><stop offset="0" stop-color="#f00"/></linearGradient>'
      + '<radialGradient id="m" r="4"><stop offset="0" stop-color="#f00"/></radialGradient></defs><path fill="url(#m)"/></svg>');
  });

  test('keeps a self-closing gradient whose link names nothing', () => {
    const markup = '<svg><linearGradient xlink:href="#gone" id="m"/></svg>';
    assert.equal(drawableMarkup(markup), markup);
  });

  test('drops filter references the renderer cannot draw', () => {
    assert.equal(drawableMarkup('<svg><path d="M0 0" fill="#000" filter="url(#k)"/></svg>'), '<svg><path d="M0 0" fill="#000"/></svg>');
  });
});

describe('strictMarkup', () => {
  test('adds the SVG namespace when the root has none', () => {
    assert.equal(strictMarkup('<svg viewBox="0 0 1 1"></svg>'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>');
  });

  test('keeps the first of an attribute given twice', () => {
    assert.equal(strictMarkup('<svg fill="red" fill="blue"></svg>'), '<svg xmlns="http://www.w3.org/2000/svg" fill="red"></svg>');
  });
});

describe('svgMarkup', () => {
  test('writes JSX props as SVG attributes and drops event and data props', () => {
    assert.equal(svgMarkup('path', { d: 'M0 0', strokeWidth: 2, onClick: () => {}, 'data-x': 1 }), '<path d="M0 0" stroke-width="2"></path>');
  });

  test('keeps the camel case of attributes SVG spells that way', () => {
    assert.equal(svgMarkup('svg', { viewBox: '0 0 24 24' }), '<svg viewBox="0 0 24 24"></svg>');
  });
});
