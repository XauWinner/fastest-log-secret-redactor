// Fastest Log Secret Redactor entry.
//
// The input is valid UTF-8 and every character the three patterns name is
// ASCII, so the whole job runs on the raw bytes held in a latin1 string:
// each byte is one char, non-ASCII bytes are never inside a match, and
// writing the result back as latin1 reproduces every untouched byte
// exactly. That avoids UTF-8 decode/encode and keeps the string one-byte
// throughout, which the regex engine also scans faster.
//
// The three passes run in the brief's order, each on the text the previous
// pass produced, so '[KEY]' and '[EMAIL]' take part in later passes
// exactly as the reference's three replace calls make them.
//
// Pass 2 (emails) is the one that decides the race. As a plain replace,
// /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g is quadratic in the
// length of a local-part run: the engine retries from every position of
// every word, consuming the run and backtracking when no '@' follows.
// On the practice log that pass alone costs ~65 ms of the reference's
// ~74 ms of string work. Anchoring the search on the '@' instead makes
// it linear: the lookbehind captures the maximal local-part run ending
// at the '@' (the local part of any match using that '@' is exactly that
// run, clipped where the previous match ended, because whether the
// domain side matches does not depend on where in the run the match
// starts), and the domain side is the brief's pattern unchanged, greedy
// backtracking and all. Candidates are visited in '@' order, which is
// also match-start order, and the scan resumes after each match, so the
// result is byte-identical to the plain replace.
//
// getBuiltinModule pulls in node:fs while skipping the module loader,
// whose startup would otherwise land in the measured CPU time.

const { readFileSync, writeFileSync, readdirSync } = process.getBuiltinModule('node:fs');

function redactEmails(s: string): string {
  const re = /(?<=([\w.+%-]+))@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  let m: RegExpExecArray | null;
  let resume = 0;
  let out: string | null = null;
  while ((m = re.exec(s))) {
    // Start of the local part: the captured run's start, clipped so it
    // never reaches back into the previous match.
    const ls = Math.max(resume, m.index - m[1].length);
    if (ls === m.index) {
      // The whole local run lies inside the previous match, so this
      // '@' has no local part left and cannot start a match.
      re.lastIndex = m.index + 1;
      continue;
    }
    out = (out === null ? '' : out) + s.slice(resume, ls) + '[EMAIL]';
    resume = m.index + m[0].length;
  }
  return out === null ? s : out + s.slice(resume);
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((f: string) => f.endsWith('.in')) as string;
const text = readFileSync(inDir + '/' + name, 'latin1');
const out = redactEmails(
  // Pass 1: /(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g, with [\w-] for the tail class.
  text.replace(/(?:sk|pk|mfk)_[\w-]{12,}/g, '[KEY]'),
  // Pass 3: /\b(?:\d{4}[- ]?){3}\d{4}\b/g with the digit groups unrolled,
  // which the regex engine runs faster than the counted form.
).replace(/\b\d\d\d\d[- ]?\d\d\d\d[- ]?\d\d\d\d[- ]?\d\d\d\d\b/g, '[CARD]');
writeFileSync(outDir + '/' + name.slice(0, -3) + '.out', out, 'latin1');
