# Fastest Nested JSON Flattener to Dotted CSV

[![make.fun bounty](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/moraclem/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/moraclem/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

Reads a JSON array of row objects, flattens nested objects into dotted
column names, and writes the table as CSV: columns sorted in JavaScript's
default string order, cells quoted only when they hold a comma, quote, LF or
CR, LF line ends throughout.

## Approach

`main.ts` is a one-line import of `main.mjs`, keeping startup work minimal.
The program decodes the input with the native `JSON.parse`, then walks each
row once. A trie keyed by path segment interns every column a single time,
so repeated rows never rebuild dotted names; a key that itself contains
dots is split into segments and lands on the same trie path as the
equivalent nested object, which is exactly how the two spellings come to
share one column. Cells are kept sparsely as column-id / finished-CSV-text
pairs in two flat arrays. After the walk, columns are sorted once and given
output ranks; rows are then emitted densely (a reused row array joined with
commas) or sparsely (cells sorted by rank, empty stretches written as one
precomputed comma run), whichever suits the table's density.

## Run

```sh
node main.ts
```

It reads the single `.in` file in `/input` (or `$MAKEFUN_INPUT_DIR`) and
writes the matching `.out` file in `/output` (or `$MAKEFUN_OUTPUT_DIR`).
Node 22+, standard library only. Verified byte-for-byte against all five
public examples, including the practice case.
