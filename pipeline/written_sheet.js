/* The written lines as a page to read: node pipeline/written_sheet.js "Title|Year" ... > docs/writing/batch-1.md, or with no titles, all of them. */
const path = require('path'); require(path.join(__dirname, '../web/words.js'));
const only = process.argv.slice(2);
for (const [kind, name] of [['movie', 'Films'], ['tv', 'Shows']]) {
  const rows = Object.entries(globalThis.WORDS[kind]).filter(([k]) => !only.length || only.includes(k)); if (!rows.length) continue;
  console.log(`\n## ${name}\n\n| | On the pick | On Compare |\n|---|---|---|`);
  for (const [k, e] of rows) console.log(`| **${k.split('|')[0]}** (${k.split('|')[1]}) | ${e[0]} ${e[4] || e[2]} | ${e[1]} ${e[5] || e[3]} |`);
}
