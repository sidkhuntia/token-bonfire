# Token bonfire

A campfire that burns free OpenCode tokens. Models write stories in a loop, each
story's last line starts the next one, and the flames are made of the letters they write.

```sh
pnpm demo    # simulated, uses no tokens
pnpm start   # real free models, needs OpenCode installed
pnpm test
```

Then open http://localhost:4242. Set `PORT` to use another port.

## What keeps it harmless

- It only offers OpenCode models with a listed price of zero.
- It runs OpenCode in its own home, `.opencode-home/`, without your login, API keys,
  `AGENTS.md` or plugins. It cannot spend credits, and models only see the story prompts.
- A run stops at its token budget. The count is estimated while a reply streams and
  corrected when it finishes, so a run can go slightly over.
- One free-limit error puts out every log until the time OpenCode gives for the reset.
- Closing the page puts the fire out.

OpenCode's terms forbid putting an unreasonable load on the service. Keep it to short
burns, and don't host this for other people.
