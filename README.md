# Token bonfire

Point any AI agent at it and watch the tokens burn. Each agent gets a seat at a 3D
campfire. What it writes flies into the flames letter by letter, each prompt lands as a
log, and its marshmallow toasts as the total climbs.

```sh
pnpm install
pnpm demo     # made-up agents, uses no tokens
pnpm start    # the real thing
```

Then open http://localhost:4242. Set `PORT` to use another port.

## Connect something

**Connect an agent** on the page gives you a command to copy. Or use the launcher from a
second terminal. It changes one run and leaves your settings alone:

```sh
node src/cli.js claude            # also: codex, opencode, gemini
node src/cli.js python app.py     # anything using an OpenAI, Anthropic or Google SDK
```

`pnpm add -g .` in this folder installs it as `bonfire`, so you can run `bonfire claude`.

For anything else, put `http://localhost:4242/to/` in front of its API address:

| Before | After |
| --- | --- |
| `https://openrouter.ai/api/v1` | `http://localhost:4242/to/openrouter.ai/api/v1` |
| `http://localhost:11434` | `http://localhost:4242/to/localhost:11434` |

To choose the name on the seat, use `http://localhost:4242/as/my-bot/to/...`.

Scripts can also report tokens they counted themselves. `input`, `output`, `text` and
`model` are optional, but send at least one of the first three:

```sh
curl http://localhost:4242/burn -d '{"source": "my script", "input": 1200, "output": 300}'
```

## How tokens are counted

- Counts come from the provider's own usage report in each reply. They cover new input,
  output, and prompt tokens written to or read from cache.
- While a reply streams, output is estimated from its length and then corrected.
- If a provider reports no usage, the page says "about". The OpenAI SDK only reports usage
  on streamed chat replies when you set `stream_options: {"include_usage": true}`.
- Totals start again from zero when you restart the bonfire.

## What it does with your keys

Requests pass through to the API you named with your key and prompt unchanged. Neither is
logged or saved. The server only listens on this computer and refuses requests from
websites.

## What it can't see

- Apps that call AI from their own servers, such as Cursor's built-in models.
- Gemini CLI signed in with Google, which ignores custom addresses.
- Websocket and AWS Bedrock streams. Codex tries a websocket first, then falls back to HTTP.

## Burn free models

This loops OpenCode's free models through campfire stories until a budget is gone. It
needs OpenCode installed. It runs in its own home, `~/.token-bonfire`, without your login,
keys or `AGENTS.md`, so it can't spend credits. It stops at the budget, at OpenCode's free
limit, or when you close the page. OpenCode's terms forbid putting an unreasonable load on
the service, so keep burns short.
