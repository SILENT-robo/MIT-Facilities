#!/usr/bin/env node
// Runs a read-only debate between Codex and Claude in a /discussion file.
// No dependencies. Works on Windows (spawn with shell: true so npm .cmd shims resolve).
//
//   node scripts/debate.mjs "<question>" [--rounds 3] [--file discussion/<slug>.md]
//
// Flags were taken from `codex exec --help` (codex-cli 0.177.3) and `claude --help`
// (Claude Code 2.1.345) on 2026-12-13.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, appendFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DISCUSSION_DIR = join(ROOT, 'discussion');
const AGENTS_FILE = join(ROOT, 'AGENTS.md');
const PROTOCOL_FILE = join(DISCUSSION_DIR, 'PROTOCOL.md');
const TURN_TIMEOUT_MS = 10 * 60 * 1000;
const IS_WIN = process.platform === 'win32';

// Override the executables if they are not on PATH, e.g. $env:CLAUDE_BIN = 'C:\path\claude.exe'
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CODEX_BIN = process.env.CODEX_BIN || 'codex';

const USAGE = `Usage: node scripts/debate.mjs "<question>" [--rounds 3] [--file discussion/<slug>.md]
       npm run debate -- "<question>" [--rounds 3] [--file discussion/<slug>.md]

Runs a read-only debate: Codex goes first, then Claude, for N rounds each,
then Claude writes a final "## Synthesis". Every turn is appended to the
discussion file as soon as it arrives. Format: discussion/PROTOCOL.md.

Options:
  --rounds <n>    Rounds per agent (default 3, max 10).
  --file <path>   Use this discussion file. If it exists, the debate continues
                  after its last completed turn (useful after a failure).
                  Default: discussion/NNN-<slug-of-question>.md, numbered after
                  the existing files.
  --dry-run       Show the plan and the CLI commands without calling them or
                  writing any file.
  -h, --help      Show this help.

CLI calls (prompt passed on stdin, 10-minute timeout per turn):
  Codex:  codex exec --sandbox read-only --ephemeral --color never -C <repo> -o <tmpfile> -
  Claude: claude -p --tools Read,Grep,Glob --allowed-tools Read,Grep,Glob
          --permission-mode dontAsk --permission-prompts none --strict-mcp-config
          --no-session-persistence --output-format text

Environment:
  CODEX_BIN, CLAUDE_BIN   Paths to the CLIs if they are not on PATH.`;

// ---- Arguments -------------------------------------------------------------
function parseCli(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      rounds: { type: 'string' },
      file: { type: 'string' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const rounds = values.rounds === undefined ? 3 : Number(values.rounds);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) {
    throw new Error('--rounds must be a whole number from 1 to 10');
  }
  return {
    help: Boolean(values.help),
    dryRun: Boolean(values['dry-run']),
    rounds,
    file: values.file,
    question: positionals.join(' ').trim(),
  };
}

// ---- Discussion file -------------------------------------------------------
function slugify(text) {
  const slug = text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return (slug.slice(0, 50).replace(/-+$/, '') || 'debate');
}

function nextDiscussionPath(question) {
  const numbers = existsSync(DISCUSSION_DIR)
    ? readdirSync(DISCUSSION_DIR).map((f) => /^(\d{3})-.*\.md$/.exec(f)).filter(Boolean).map((m) => Number(m[1]))
    : [];
  const next = numbers.length ? Math.max(...numbers) + 1 : 1;
  return join(DISCUSSION_DIR, `${String(next).padStart(3, '0')}-${slugify(question)}.md`);
}

const HEADING_RE = /^##\s+(Codex|Claude)\s+[—–-]+\s+round\s+(\d+)\s*$/gim;

/** The next (agent, round) to run, based on the turns already in the file. */
function nextTurn(content) {
  let last = null;
  for (const m of content.matchAll(HEADING_RE)) last = { agent: m[1], round: Number(m[2]) };
  if (!last) return { agent: 'Codex', round: 1 };
  return last.agent === 'Codex' ? { agent: 'Claude', round: last.round } : { agent: 'Codex', round: last.round + 1 };
}

/** Turns to run: `rounds` more rounds, starting at `start`, then the synthesis. */
function planTurns(start, rounds) {
  const turns = [];
  const lastRound = start.round + rounds - 1;
  let { agent, round } = start;
  while (round <= lastRound) {
    turns.push({ agent, round });
    if (agent === 'Codex') agent = 'Claude';
    else { agent = 'Codex'; round += 1; }
  }
  turns.push({ agent: 'Claude', synthesis: true });
  return turns;
}

const headingFor = (turn) => (turn.synthesis ? '## Synthesis' : `## ${turn.agent} — round ${turn.round}`);

// ---- Prompts ---------------------------------------------------------------
function buildPrompt(turn, discussionPath) {
  const agents = readFileSync(AGENTS_FILE, 'utf8');
  const protocol = readFileSync(PROTOCOL_FILE, 'utf8');
  const discussion = readFileSync(discussionPath, 'utf8');
  const task = turn.synthesis
    ? 'You are Claude. Write the final synthesis turn titled "## Synthesis", following the synthesis rules in PROTOCOL.md. Output only the turn in markdown.'
    : `You are ${turn.agent}. Write your round ${turn.round} turn following PROTOCOL.md. Output only the turn in markdown.`;
  return [
    '===== AGENTS.md =====', agents.trim(), '',
    '===== discussion/PROTOCOL.md =====', protocol.trim(), '',
    `===== ${relative(ROOT, discussionPath).replace(/\\/g, '/')} (the discussion so far) =====`, discussion.trim(), '',
    '===== Your task =====',
    'You are read-only: do not edit, create or delete any file. You may read the repository to check evidence.',
    task, '',
  ].join('\n');
}

/** Keep only the turn body: drop code fences around the whole reply and any heading the agent wrote. */
function cleanReply(text) {
  let out = text.replace(/\r\n/g, '\n').trim();
  const fenced = /^```(?:markdown|md)?\n([\s\S]*?)\n```$/i.exec(out);
  if (fenced) out = fenced[1].trim();
  out = out.replace(/^#{1,3}\s+(?:(?:Codex|Claude)\s+[—–-]+\s+round\s+\d+|Synthesis)\s*\n+/i, '');
  return out.trim();
}

// ---- Running the CLIs ------------------------------------------------------
/** Quote one argument for cmd.exe / sh when spawn runs through a shell. */
function q(arg) {
  const s = String(arg);
  if (s === '-' || /^[\w.,:\\/=@+-]+$/.test(s)) return s;
  return IS_WIN ? `"${s.replace(/"/g, '""')}"` : `'${s.replace(/'/g, `'\\''`)}'`;
}

function commandFor(agent, outFile) {
  if (agent === 'Codex') {
    return {
      bin: CODEX_BIN,
      args: ['exec', '--sandbox', 'read-only', '--ephemeral', '--color', 'never', '-C', ROOT, '-o', outFile, '-'],
    };
  }
  return {
    bin: CLAUDE_BIN,
    args: [
      '-p',
      '--tools', 'Read,Grep,Glob',
      '--allowed-tools', 'Read,Grep,Glob',
      '--permission-mode', 'dontAsk',
      '--permission-prompts', 'none',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--output-format', 'text',
    ],
  };
}

function killTree(child) {
  if (!child.pid) return;
  if (IS_WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGKILL');
}

function runAgent(agent, prompt, label) {
  const outFile = join(tmpdir(), `debate-${process.pid}-${Date.now()}.txt`);
  const { bin, args } = commandFor(agent, outFile);
  const started = Date.now();
  return new Promise((resolvePromise, reject) => {
    const child = spawn([q(bin), ...args.map(q)].join(' '), {
      cwd: ROOT,
      shell: true,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(ticker);
      try { rmSync(outFile, { force: true }); } catch { /* ignore */ }
      if (err) reject(err); else resolvePromise(value);
    };
    const timer = setTimeout(() => {
      killTree(child);
      finish(new Error(`timed out after ${TURN_TIMEOUT_MS / 60000} minutes`));
    }, TURN_TIMEOUT_MS);
    const ticker = setInterval(() => {
      console.log(`  ... ${label} still working (${Math.round((Date.now() - started) / 1000)}s)`);
    }, 30000);

    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    child.on('error', (e) => finish(new Error(`could not start ${bin}: ${e.message}`)));
    child.on('close', (code) => {
      let reply = stdout;
      if (agent === 'Codex' && existsSync(outFile)) {
        const last = readFileSync(outFile, 'utf8');
        if (last.trim()) reply = last;
      }
      const tail = (stderr.trim() || stdout.trim()).split('\n').slice(-15).join('\n');
      if (code !== 0) return finish(new Error(`${bin} exited with code ${code}${tail ? `\n${tail}` : ''}`));
      if (/^\s*(Not logged in|Invalid API key)/i.test(reply)) return finish(new Error(`${bin}: ${reply.trim()}`));
      if (!reply.trim()) return finish(new Error(`${bin} returned an empty reply${tail ? `\n${tail}` : ''}`));
      finish(null, { reply, seconds: Math.round((Date.now() - started) / 1000) });
    });
    child.stdin.on('error', () => { /* the close handler reports the failure */ });
    child.stdin.end(prompt, 'utf8');
  });
}

// ---- Main ------------------------------------------------------------------
async function main() {
  let opts;
  try { opts = parseCli(process.argv.slice(2)); }
  catch (e) { console.error(`Error: ${e.message}\n\n${USAGE}`); process.exit(2); }

  if (opts.help) { console.log(USAGE); return; }
  if (!opts.question && !(opts.file && existsSync(resolve(ROOT, opts.file)))) {
    console.error(`Error: give a question in quotes (or --file pointing at an existing discussion).\n\n${USAGE}`);
    process.exit(2);
  }
  for (const f of [AGENTS_FILE, PROTOCOL_FILE]) {
    if (!existsSync(f)) { console.error(`Error: missing ${relative(ROOT, f)}`); process.exit(2); }
  }

  const discussionPath = opts.file ? resolve(ROOT, opts.file) : nextDiscussionPath(opts.question);
  const rel = relative(ROOT, discussionPath).replace(/\\/g, '/');
  const exists = existsSync(discussionPath);
  const content = exists ? readFileSync(discussionPath, 'utf8') : '';
  const turns = planTurns(nextTurn(content), opts.rounds);

  if (opts.dryRun) {
    console.log(`Discussion file: ${rel}${exists ? ' (exists, will continue)' : ' (would be created)'}`);
    console.log(`Turns: ${turns.map(headingFor).map((h) => h.replace(/^## /, '')).join(' -> ')}`);
    for (const agent of ['Codex', 'Claude']) {
      const { bin, args } = commandFor(agent, join(tmpdir(), 'debate-reply.txt'));
      console.log(`${agent}: ${[q(bin), ...args.map(q)].join(' ')}  < prompt on stdin`);
    }
    return;
  }

  mkdirSync(dirname(discussionPath), { recursive: true });
  if (!exists) {
    writeFileSync(discussionPath, `# ${opts.question}\n`, 'utf8');
  } else if (opts.question && !content.includes(opts.question)) {
    appendFileSync(discussionPath, `\n> Question for this run: ${opts.question}\n`, 'utf8');
  }
  console.log(`Debate file: ${rel}`);
  console.log(`Plan: ${turns.map(headingFor).map((h) => h.replace(/^## /, '')).join(' -> ')}\n`);

  for (const turn of turns) {
    const heading = headingFor(turn);
    const label = heading.replace(/^## /, '');
    console.log(`> ${label}: asking ${turn.agent}...`);
    try {
      const { reply, seconds } = await runAgent(turn.agent, buildPrompt(turn, discussionPath), label);
      const body = cleanReply(reply);
      appendFileSync(discussionPath, `\n${heading}\n\n${body}\n`, 'utf8');
      console.log(`  done in ${seconds}s, ${body.split(/\s+/).filter(Boolean).length} words appended\n`);
    } catch (e) {
      const when = new Date().toISOString();
      const quoted = String(e.message).split('\n').map((l) => `> ${l}`).join('\n');
      appendFileSync(discussionPath, `\n> **Debate stopped** (${when}): ${label} failed.\n${quoted}\n`, 'utf8');
      console.error(`  FAILED: ${e.message}`);
      console.error(`\nStopped. The error is in ${rel}. Fix it, then continue with:\n  node scripts/debate.mjs --file ${rel} --rounds <n>`);
      process.exit(1);
    }
  }
  console.log(`Finished. Read ${rel}, then record the decision in discussion/DECISIONS.md.`);
}

main();
