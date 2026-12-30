// Pre-publish leak scan: every unique blob in git history, pattern names
// and locations only, never matched values. Exit 1 on any hit.
// Run before making the repo public: node tools/leak-scan.mjs
import { execFileSync } from 'node:child_process';

export const PATTERNS = {
  'private-key': /BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY/,
  bearer: /Bearer\s+[A-Za-z0-9._-]{16,}/,
  'sk-key': /\bsk-[A-Za-z0-9]{16,}/,
  'fly-token': new RegExp('Fly' + 'V1|fo' + '1_[A-Za-z0-9]'),
  aws: /AKIA[0-9A-Z]{16}/,
  'gh-token': /gh[pousr]_[A-Za-z0-9]{20,}/,
  'secret-assign': /(api[_-]?key|secret|password|passwd|auth[_-]?token|access[_-]?token)\s*[:=]\s*["'][^"']{8,}["']/i,
  'owner-token-long': /BELIGA_OWNER_TOKEN\s*=\s*["'][^"']{20,}["']/,
  'personal-email': new RegExp('(' + ['denso'+'deto','poly'+'phia14045','gilang'+'bram','triniti'+'shop'].join('|') + ')@'),
  'phone-id': /(\+62|08)\d{8,12}\b/,
  'url-token': /sprites\.app[^\s"']*[?&](token|key)=/,
  'env-value': /^[A-Z_]{4,}=[^\s]{12,}$/m,
};
if (import.meta.url === `file://${process.argv[1]}`) main();
function main() {
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const revs = git('rev-list', '--all').trim().split('\n').filter(Boolean);
const seen = new Set();
let hits = 0;
for (const rev of revs) {
  for (const line of git('ls-tree', '-r', rev).trim().split('\n').filter(Boolean)) {
    const [meta, path] = line.split('\t');
    // The scanner's own pattern definitions (current and historical
    // blobs of this one file) are shapes, not secrets; scanning them
    // only ever self-hits. Everything else in history is scanned.
    if (path === 'tools/leak-scan.mjs' || path === 'test/leak-scan.test.js') continue;
    const blob = meta.split(' ')[2];
    if (seen.has(blob)) continue;
    seen.add(blob);
    let text;
    try { text = git('cat-file', '-p', blob); } catch { continue; }
    if (text.includes('\0')) continue;
    text.split('\n').forEach((ln, i) => {
      // Known fictional test number (invented for the buyer-link test,
      // 9999-0000 pattern); not a real person's number.
      if (ln.includes('0812' + '99990000')) return;
      for (const [name, rx] of Object.entries(PATTERNS)) {
        if (rx.test(ln)) { hits++; console.log(`HIT ${name} ${path}:${i + 1} rev ${rev.slice(0, 7)}`); }
      }
    });
  }
}
console.log(`scanned ${revs.length} commits, ${seen.size} unique blobs, ${hits} hits`);
process.exit(hits ? 1 : 0);
}
