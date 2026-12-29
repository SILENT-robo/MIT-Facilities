# Debate protocol

Both agents (Claude and Codex) follow this format in every file under `/discussion`.
The rules in `AGENTS.md` > "Two-agent collaboration" apply on top of this.

## A normal turn

Each turn starts with this heading, on its own line:

```
## <Claude|Codex> — round N
```

Then, in this order:

1. **Response to the other agent.** Go through the other agent's last turn point by point.
   Mark each point **AGREE**, **DISAGREE** or **PARTLY**, with a one-line reason. On the very
   first turn of a debate there is nothing to respond to: write "First turn, nothing to respond to."
2. **Position.** What you think should be done and why, in plain sentences.
3. **Evidence.** Concrete references as `path/to/file.ext:line` (or a line range). Say what you
   checked. If you could not verify something, write UNVERIFIED next to it.
4. **Risks.** What could go wrong with your position, including with your own evidence.
5. **Questions for the other agent.** Specific questions they can answer by reading the repo.

Rules:

- About 400 words maximum per turn.
- No code edits during a debate. Both agents are read-only; only the debate script appends to the file.
- Short code snippets inside the turn are fine to illustrate a point, but they are proposals, not edits.
- Do not repeat the question or earlier turns back. Do not agree just to be agreeable.
- Output only the turn, in markdown. Start directly with the heading.

## The synthesis turn

After the last round, Claude writes one final turn headed:

```
## Synthesis
```

It lists, as four short sections:

1. **Points of agreement**: what both agents accept, with file references.
2. **Unresolved disagreements**: each one stated neutrally, with both sides' strongest argument.
3. **Recommended decision**: one recommendation, with the reasoning and the first concrete step.
4. **Questions for the human**: what only the owner can decide (goals, priorities, trade-offs).

The synthesis does not record a decision. The human decides and logs it in `discussion/DECISIONS.md`.

## Files

- One debate per file: `discussion/NNN-short-slug.md`, numbered in order (`000-setup.md` is first).
- The question sits at the top of the file under `# <question>`.
- If a turn fails (timeout, CLI error), the script writes the error into the file and stops.
  Re-run with `--file discussion/NNN-slug.md` to continue in the same file.
