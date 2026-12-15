import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// Flatten nested row objects into a dotted-column CSV table. main.ts is a
// one-line import of this file, which keeps the type-stripping loader's work
// (and therefore startup) as small as possible.
//
// Approach: JSON.parse does the decoding (native and fast). A trie keyed by
// path segment interns every column once, so repeated rows never rebuild
// dotted names; a key that itself contains dots is split into segments, which
// lands it on exactly the same trie path as the equivalent nested object.
// Cells are stored sparsely as (column id, finished CSV text) pairs in two
// flat arrays. Once every column is known they are sorted once, each column
// gets its output rank, and rows are emitted either densely (reused array +
// join) or sparsely (cells sorted by rank, empty stretches written as one
// precomputed run of commas), whichever suits the table's density.

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const files = readdirSync(inDir);
let inName = files[0];
for (let i = 0; i < files.length; i++) {
  if (files[i].endsWith('.in')) { inName = files[i]; break; }
}
const outName = inName.slice(0, -3) + '.out';

const rows = JSON.parse(readFileSync(inDir + '/' + inName, 'utf8'));

if (rows.length === 0) {
  writeFileSync(outDir + '/' + outName, '\n');
} else {
  // Trie nodes in parallel arrays; node 0 is the root.
  const kids = [new Map()]; // segment -> child node index
  const nodeCol = [-1];               // column id ending at this node, or -1
  const nodeName = [''];              // full dotted name of this node
  const colNames = [];                // column id -> dotted name

  const cellCol = [];                 // flat sparse cells: column ids
  const cellText = [];                // flat sparse cells: finished CSV text
  const rowStart = new Array(rows.length + 1);

  // Create the trie path for a key that missed the fast lookup in walk()
  // (so the parent table is known not to hold the key itself). Keys without
  // a dot (the overwhelming majority) take a single step.
  function step(parent, key, table0) {
    if (key.indexOf('.') === -1) {
      const node = kids.length;
      table0.set(key, node);
      kids.push(new Map());
      nodeCol.push(-1);
      nodeName.push(parent === 0 ? key : nodeName[parent] + '.' + key);
      return node;
    }
    const parts = key.split('.');
    let node = parent;
    for (let i = 0; i < parts.length; i++) {
      const table = kids[node];
      let next = table.get(parts[i]);
      if (next === undefined) {
        next = kids.length;
        table.set(parts[i], next);
        kids.push(new Map());
        nodeCol.push(-1);
        nodeName.push(node === 0 ? parts[i] : nodeName[node] + '.' + parts[i]);
      }
      node = next;
    }
    return node;
  }

  const NEED = /[,\n\r]/;
  function quoted(s) {
    // A quote anywhere settles it: wrap and double, no other scan needed.
    if (s.indexOf('"') !== -1) return '"' + s.replaceAll('"', '""') + '"';
    if (NEED.test(s)) return '"' + s + '"';
    return s;
  }
  function quotedArray(v) {
    const s = JSON.stringify(v);
    if (v.length >= 2) {
      // Two or more items means a comma separator, so quoting is certain;
      // only the quote-doubling question remains.
      return s.indexOf('"') === -1 ? '"' + s + '"'
        : '"' + s.replaceAll('"', '""') + '"';
    }
    return quoted(s);
  }

  function walk(obj, node) {
    const table = kids[node];
    for (const key in obj) {
      const v = obj[key];
      let child = table.get(key);
      if (child === undefined) child = step(node, key, table);
      const t = typeof v;
      if (t === 'string') {
        pushCell(child, quoted(v));
      } else if (t === 'object') {
        if (v === null) pushCell(child, '');
        else if (Array.isArray(v)) pushCell(child, quotedArray(v));
        else walk(v, child);
      } else {
        // number or boolean: String() matches the JSON spelling here
        pushCell(child, String(v));
      }
    }
  }

  function pushCell(node, text) {
    let col = nodeCol[node];
    if (col === -1) {
      col = colNames.length;
      nodeCol[node] = col;
      colNames.push(nodeName[node]);
    }
    cellCol.push(col);
    cellText.push(text);
  }

  for (let r = 0; r < rows.length; r++) {
    rowStart[r] = cellCol.length;
    walk(rows[r], 0);
  }
  rowStart[rows.length] = cellCol.length;

  const ncols = colNames.length;
  const parts = [];

  if (ncols === 0) {
    parts.push('\n'.repeat(rows.length + 1));
  } else {
    // Sort column ids by name in default (UTF-16 code unit) order.
    const order = new Array(ncols);
    for (let i = 0; i < ncols; i++) order[i] = i;
    order.sort((a, b) => (colNames[a] < colNames[b] ? -1 : 1));
    const rank = new Int32Array(ncols);
    const header = new Array(ncols);
    for (let i = 0; i < ncols; i++) {
      rank[order[i]] = i;
      header[i] = quoted(colNames[order[i]]);
    }
    parts.push(header.join(','), '\n');

    const avgCells = cellCol.length / rows.length;
    if (avgCells * 2 >= ncols || ncols <= 24 ||
        (avgCells >= 40 && avgCells * 4 >= ncols)) {
      // Dense emission: one reused row array, reset only touched slots.
      const dense = new Array(ncols).fill('');
      for (let r = 0; r < rows.length; r++) {
        const start = rowStart[r];
        const end = rowStart[r + 1];
        for (let i = start; i < end; i++) {
          const rk = rank[cellCol[i]];
          cellCol[i] = rk;
          dense[rk] = cellText[i];
        }
        parts.push(dense.join(','), '\n');
        for (let i = start; i < end; i++) dense[cellCol[i]] = '';
      }
    } else {
      // Sparse emission: sort each row's cells by rank (insertion sort suits
      // the small per-row counts), then write empty stretches as comma runs.
      const commas = new Array(ncols + 1);
      commas[0] = '';
      for (let i = 1; i <= ncols; i++) commas[i] = commas[i - 1] + ',';
      for (let r = 0; r < rows.length; r++) {
        const start = rowStart[r];
        const end = rowStart[r + 1];
        for (let i = start; i < end; i++) cellCol[i] = rank[cellCol[i]];
        for (let i = start + 1; i < end; i++) {
          const rk = cellCol[i];
          const text = cellText[i];
          let j = i - 1;
          while (j >= start && cellCol[j] > rk) {
            cellCol[j + 1] = cellCol[j];
            cellText[j + 1] = cellText[j];
            j--;
          }
          cellCol[j + 1] = rk;
          cellText[j + 1] = text;
        }
        let prev = 0;
        for (let i = start; i < end; i++) {
          const rk = cellCol[i];
          parts.push(commas[rk - prev], cellText[i]);
          prev = rk;
        }
        if (end === start) {
          parts.push(commas[ncols - 1]);
        } else {
          parts.push(commas[ncols - 1 - prev]);
        }
        parts.push('\n');
      }
    }
  }

  writeFileSync(outDir + '/' + outName, parts.join(''));
}
