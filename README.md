# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/yappp4/top10-word-freq-yapp/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/yappp4/top10-word-freq-yapp/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Entry for the make.fun bounty
[Fastest Top-10 Word Frequency Sprint in Node](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636):
read the single input file in `MAKEFUN_INPUT_DIR` (fallback `/input`),
count lowercase `a-z` words separated by whitespace, and write the ten
most frequent words to the matching `.out` file in `MAKEFUN_OUTPUT_DIR`
(fallback `/output`), one `word count` per line, count descending and
ties in ascending lexicographic order. Fewer than ten distinct words
writes all of them; no words writes an empty file.

## Run

```sh
node main.ts
```

Node.js 22 standard library only, no dependencies, no network.

## Design

Least CPU wins, so the program makes one pass over the raw input bytes
and allocates no string per word in the common case:

- Words of at most 10 letters are packed base-32 (5 bits per letter,
  digits 1-26) into an exact integer key below 2^50 and counted in a
  custom open-addressing hash table over typed arrays
  (`Float64Array` keys, `Int32Array` counts). Equality is the full
  packed key, so two different words can never merge, whatever their
  hashes.
- Longer words (the tests hold words up to 3,000 letters sharing long
  prefixes) go to a second open-addressing table bucketed by a sampled
  hash plus length; a bucket hit counts only after a full
  byte-for-byte `Buffer.compare`, so sampled-hash collisions between
  distinct long words resolve exactly.
- Both tables double and rehash before load passes 3/4, so table size
  never limits correctness at any input size or distinct-word count.
- The top 10 are selected in one pass over the distinct entries only,
  keeping a sorted list of at most ten; packed keys are decoded back
  to letters only for entries that can reach the top 10. Ties at the
  10th place are settled by full lexicographic word order, including
  prefix words (`ab` before `aba`).

Counts are 32-bit integers, comfortably past the largest test count.
Whitespace is any byte outside `a-z` (spaces, tabs, CR, LF, runs of
them, leading or trailing), and a final word with no trailing
whitespace is counted.

## Verification

- All 4 public examples from the kit match byte-for-byte, including the
  1.37 MB practice case.
- 71 local checks pass: the brief's sample, empty and whitespace-only
  input, `constructor`, prefix ties, 10th-place ties, 3,000-letter
  words sharing a 2,999-letter prefix, mixed whitespace, table-growth
  cases (200,000 distinct short words; 20,000 distinct long words),
  and randomized fuzzing against a naive `Map` reference.
- Benchmarked against a latin1-scan + `Map` reference, a regex-split +
  `Map` version, and a byte-level hash table on the practice case and
  synthetic small-vocabulary, 88k-distinct, all-tied, prose-like and
  long-word inputs; the packed-key table was fastest or tied-fastest
  on every shape except long words, where the byte table with native
  compare won — hence the hybrid.

## License

MIT. See [LICENSE](LICENSE).
