const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../growth/business.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
function boot(search) {
  const window = {};
  const element = (dataset) => ({dataset, handlers: {}, addEventListener(name, fn) { this.handlers[name] = fn; }});
  const owner = element({action: 'owner'});
  const preview = element({action: 'preview'});
  const example = element({example: 'hotel'});
  const document = {querySelectorAll: s => s === '[data-action]' ? [owner, preview] : s === '[data-example]' ? [example] : [], getElementById: () => ({hidden: true})};
  vm.runInNewContext(script, {window, document, location: {search}, URLSearchParams});
  return {snapshot: () => window.BiteGrowthPreview.snapshot(), owner, preview, example};
}
for (const [query, source] of [['','direct'], ['?src=search','search'], ['?src=qr','qr'], ['?src=referral','referral'], ['?src=share','share'], ['?src=qr&src=share','direct'], ['?src=person%40example.test&token=private','direct'], ['?src=SEARCH','direct']]) {
  test(`coarse source ${source}: ${query || 'empty'}`, () => {
    const state = boot(query).snapshot();
    assert.equal(state.source, source);
    assert.equal(state.counts.view, 1);
    assert.equal(JSON.stringify(state).includes('private'), false);
    assert.deepEqual(Object.keys(state).sort(), ['counts', 'source']);
  });
}
test('counts are isolated, snapshots are copies, only open examples count', () => {
  const a = boot('?src=qr');
  a.owner.handlers.click(); a.preview.handlers.click();
  a.example.open = true; a.example.handlers.toggle();
  a.example.open = false; a.example.handlers.toggle();
  const state = a.snapshot();
  assert.equal(state.counts.owner, 1);
  assert.equal(state.counts.preview, 1);
  assert.equal(state.counts.example, 1);
  state.counts.owner = 100;
  assert.equal(a.snapshot().counts.owner, 1);
  assert.equal(boot('?src=qr').snapshot().counts.owner, 0);
});
test('no browser storage, network or raw referral persistence in preview script', () => {
  assert.doesNotMatch(script, /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|cookie)\b/);
  assert.doesNotMatch(html, /<form\b|<iframe\b|<script\s+src=|https?:\/\//i);
});
