import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFallbackMonogramBadge,
  moveLinkToPosition,
  suggestWebsiteNameFromUrl,
  validateLinkUrlClient,
} from '../src/links/linksHelpers.ts';

test('validateLinkUrlClient accepts valid public http/https URLs and rejects invalid/unsafe ones', () => {
  assert.equal(validateLinkUrlClient('https://www.youtube.com'), null);
  assert.equal(validateLinkUrlClient('https://github.com/torvalds/linux'), null);
  assert.equal(validateLinkUrlClient('http://example.com'), null);

  assert.ok(validateLinkUrlClient('') !== null);
  assert.ok(validateLinkUrlClient('not a url') !== null);
  assert.ok(validateLinkUrlClient('javascript:alert(1)') !== null);
  assert.ok(validateLinkUrlClient('ftp://example.com/file') !== null);
  assert.ok(validateLinkUrlClient('https://user:pass@github.com') !== null);
  assert.ok(validateLinkUrlClient('http://localhost:3000') !== null);
  assert.ok(validateLinkUrlClient('http://mybox.local') !== null);
});

test('suggestWebsiteNameFromUrl suggests recognizable editable titles and monogram fallback is stable', () => {
  assert.equal(suggestWebsiteNameFromUrl('https://www.youtube.com/watch?v=123'), 'YouTube');
  assert.equal(suggestWebsiteNameFromUrl('https://github.com'), 'GitHub');
  assert.equal(suggestWebsiteNameFromUrl('https://www.linkedin.com/in/me'), 'LinkedIn');
  assert.equal(suggestWebsiteNameFromUrl('https://docs.rust-lang.org/book/'), 'Rust-lang');
  assert.equal(suggestWebsiteNameFromUrl('invalid'), '');

  const a = getFallbackMonogramBadge('github.com', 'GitHub');
  const b = getFallbackMonogramBadge('github.com', 'GitHub');
  assert.deepEqual(a, b);
  assert.equal(a.letter, 'G');
});

test('moves links in both directions without mutating the existing order', () => {
  const links = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(moveLinkToPosition(links, 'c', 'a')?.map(x => x.id), ['c', 'a', 'b']);
  assert.deepEqual(moveLinkToPosition(links, 'a', 'c')?.map(x => x.id), ['b', 'c', 'a']);
  assert.deepEqual(links.map(x => x.id), ['a', 'b', 'c']);
  assert.equal(moveLinkToPosition(links, 'a', 'a'), null);
  assert.equal(moveLinkToPosition(links, 'missing', 'a'), null);
  assert.equal(moveLinkToPosition(links, 'a', 'missing'), null);
});
