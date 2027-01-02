import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CatalogInstructions } from '../src/components/catalog/plugins/CatalogInstructions.tsx';

test('catalog instructions are rendered as inert, reviewable text', () => {
  const html = renderToStaticMarkup(createElement(CatalogInstructions, { instructions: '<script>alert(1)</script>\nCheck the project.' }));
  assert.match(html, /Review instructions/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /Check the project/);
});
test('empty instructions do not display an unusable review control', () => {
  assert.equal(renderToStaticMarkup(createElement(CatalogInstructions, { instructions: ' ' })), '');
});
