// Fastest nested-JSON flattener to dotted CSV (Node 22).
//
// The tables are sparse (the practice case: 912 columns, ~11 cells per
// row), so the winning shape is: flatten each row once into
// [column, escapedCell] pairs, sort the column names once, then build
// each output line by splicing its few cells into runs of commas
// (",".repeat) instead of materialising a 912-wide array per row.
// Escaping happens during flattening, exactly once per present cell;
// missing and null cells never touch the escape check at all.
import * as fs from 'fs';

const indir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outdir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = fs.readdirSync(indir)[0];
const rows = JSON.parse(fs.readFileSync(indir + '/' + name, 'utf8'));

const NEEDS_QUOTE = /[",\n\r]/;
function esc(s) {
  return NEEDS_QUOTE.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const columns = new Set();
const flatRows = new Array(rows.length);

// Recursive walk (nesting is capped at 32 levels): nested plain
// objects recurse, arrays stay whole as compact JSON text. for-in
// over a JSON.parse object visits exactly its own keys and measured
// faster than Object.keys plus an explicit stack.
function walk(obj, prefix, pairs) {
  for (const key in obj) {
    const value = obj[key];
    const col = prefix + key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      walk(value, col + '.', pairs);
    } else {
      columns.add(col);
      let cell;
      if (value === null) cell = '';
      else if (typeof value === 'string') cell = esc(value);
      else if (typeof value === 'object') cell = esc(JSON.stringify(value));
      else cell = String(value); // number / boolean, JSON spelling
      pairs.push([col, cell]);
    }
  }
}

for (let i = 0; i < rows.length; i++) {
  const pairs = [];
  walk(rows[i], '', pairs);
  flatRows[i] = pairs;
}

const sorted = [...columns].sort(); // default UTF-16 code-unit order
const colIndex = new Map();
for (let i = 0; i < sorted.length; i++) colIndex.set(sorted[i], i);

const parts = new Array(rows.length + 1);
parts[0] = sorted.map(esc).join(',');
const lastCol = sorted.length - 1;

for (let i = 0; i < flatRows.length; i++) {
  const pairs = flatRows[i];
  // Resolve column names to positions, then order cells left to right.
  const cells = new Array(pairs.length);
  for (let j = 0; j < pairs.length; j++) {
    cells[j] = [colIndex.get(pairs[j][0]), pairs[j][1]];
  }
  cells.sort((a, b) => a[0] - b[0]);
  let line = '';
  let pos = 0; // next column index not yet written
  for (let j = 0; j < cells.length; j++) {
    const idx = cells[j][0];
    // Commas for the empty columns before idx, plus the separator
    // before idx itself when something precedes it.
    const commas = idx - pos + (pos > 0 ? 1 : 0);
    if (commas > 0) line += ','.repeat(commas);
    line += cells[j][1];
    pos = idx + 1;
  }
  if (cells.length === 0) {
    if (lastCol > 0) line = ','.repeat(lastCol);
  } else if (pos <= lastCol) {
    line += ','.repeat(lastCol - pos + 1);
  }
  parts[i + 1] = line;
}

fs.mkdirSync(outdir, { recursive: true });
fs.writeFileSync(
  outdir + '/' + name.replace(/\.[^.]*$/, '.out'),
  parts.join('\n') + '\n',
);
