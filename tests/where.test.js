const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs');
const Where = require('../web/next/where.js');
const url = (zone, languages, title = 'Heat') => Where.url(title, zone, languages);
const search = 'https://www.justwatch.com/';

test('the time zone decides the country', () => {
  assert.equal(url('Europe/London', ['en-US']), search + 'uk/search?q=Heat');
  assert.equal(url('America/New_York', ['de-DE']), search + 'us/search?q=Heat');
  assert.equal(url('Europe/Berlin', []), search + 'de/Suche?q=Heat');
  assert.equal(url('Asia/Tokyo', []), search + `jp/${encodeURIComponent('検索')}?q=Heat`);
  assert.equal(url('Asia/Kolkata', []), search + 'in/search?q=Heat');
  assert.equal(url('Asia/Calcutta', []), search + 'in/search?q=Heat');
  assert.equal(url('Atlantic/Reykjavik', []), search + 'is/leita?q=Heat');
  assert.equal(url('Iceland', []), search + 'is/leita?q=Heat');
});

test('without a zone, the region in the languages, then the US', () => {
  assert.equal(url('Mars/Olympus', ['pt-BR']), search + 'br/busca?q=Heat');
  assert.equal(url(undefined, ['en', 'en-GB']), search + 'uk/search?q=Heat');
  assert.equal(url('UTC', ['zh-Hant-TW']), search + 'tw/search?q=Heat');
  assert.equal(url(undefined, undefined), search + 'us/search?q=Heat');
  assert.equal(url('', ['en']), search + 'us/search?q=Heat');
  assert.equal(url('toString', ['constructor']), search + 'us/search?q=Heat');
});

test('a country JustWatch lacks falls through', () => {
  assert.equal(url('Asia/Kathmandu', []), search + 'us/search?q=Heat');
  assert.equal(url('Asia/Kathmandu', ['ne-NP', 'en-IN']), search + 'in/search?q=Heat');
});

test('the title is encoded', () => {
  assert.equal(url('Europe/Paris', [], 'Amélie & Who? #1'), search + 'fr/recherche?q=Am%C3%A9lie%20%26%20Who%3F%20%231');
});

test('the table stays small', () => {
  assert.ok(fs.statSync(__dirname + '/../web/next/where.js').size < 12 * 1024);
});
