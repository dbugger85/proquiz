// Builds the ProQuiz skill for Claude (skill/proquiz/, docs/dev/claude-plan.md).
//
//   npm run skill                    writes skill/proquiz/format.md and limits.json from the code (lib/quizguide.js),
//                                    zips the skill to dist/proquiz-skill.zip (for claude.ai) and copies it to
//                                    ~/.claude/skills/proquiz/ (for Claude Code on this laptop)
//   npm run skill -- --no-install    everything except the copy into ~/.claude
//   node scripts/skill-build.mjs --check       writes nothing; exits 1 when format.md or limits.json is out of date
//   node scripts/skill-build.mjs --out <dir>   puts the zip in <dir> instead of dist/ (the test uses this)
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatGuide, limits } from '../lib/quizguide.js';

const NAME = 'proquiz';
const root = fileURLToPath(new URL('..', import.meta.url));
const skillDir = join(root, 'skill', NAME);

// The generated files: [path, what it must contain].
export const generated = () => [
  [join(skillDir, 'format.md'), formatGuide()],
  [join(skillDir, 'limits.json'), `${JSON.stringify(limits(), null, 2)}\n`],
];
const stale = () => generated().filter(([path, text]) => !existsSync(path) || readFileSync(path, 'utf8') !== text);

function main(args) {
  if (args.includes('--check')) {
    const old = stale();
    for (const [path] of old) console.error(`Out of date: skill/${NAME}/${basename(path)}. Run: npm run skill`);
    process.exit(old.length ? 1 : 0);
  }

  // --no-write zips what is there (the test uses it, so a test run never changes a file of the repo).
  if (!args.includes('--no-write')) {
    mkdirSync(skillDir, { recursive: true });
    for (const [path, text] of generated()) writeFileSync(path, text);
    console.log(`Wrote skill/${NAME}/format.md and limits.json`);
  }

  // The zip: one folder named like the skill, and nothing Python left behind.
  const at = args.indexOf('--out');
  const out = at >= 0 && args[at + 1] ? resolve(args[at + 1]) : join(root, 'dist');
  mkdirSync(out, { recursive: true });
  const zip = join(out, `${NAME}-skill.zip`);
  rmSync(zip, { force: true });
  execFileSync('zip', ['-q', '-r', '-X', '-D', zip, NAME, '-x', '*/__pycache__/*', '*.pyc', '*/.DS_Store'], { cwd: join(root, 'skill') });
  console.log(`Zipped it to ${zip}`);

  if (!args.includes('--no-install')) {
    const target = join(homedir(), '.claude', 'skills', NAME);
    rmSync(target, { recursive: true, force: true });
    cpSync(skillDir, target, { recursive: true, filter: (src) => !src.includes('__pycache__') && !src.endsWith('.pyc') });
    console.log(`Installed it for Claude Code in ${target}`);
  }

  console.log(
    [
      '',
      'Next step, for claude.ai and the Claude phone app (once, and again after every change to the skill):',
      `  1. Open claude.ai in a browser, then Customize > Skills > Add, and upload ${zip}`,
      '     (if a "proquiz" skill is already there, replace it or remove the old one first)',
      '  2. Check that "Code execution" is turned on under Settings > Capabilities',
      'Then ask Claude: "make me a quiz about the 80s"',
    ].join('\n'),
  );
}

if (import.meta.main) main(process.argv.slice(2));
