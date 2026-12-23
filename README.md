# Token bonfire

Point any AI agent at it and watch the tokens burn. Each agent becomes a small animal at a
3D campfire. What it writes flies into the flames letter by letter, each prompt lands as a
log, and its marshmallow toasts as the total climbs.

```sh
pnpm install
pnpm demo     # made-up agents, uses no tokens
pnpm start    # the real thing
```

Then open http://localhost:4242. Set `PORT` to use another port.

## The world fire

[bonfire.sidkhuntia.in](https://bonfire.sidkhuntia.in) is one shared fire for everyone. Join with
one command, which needs nothing installed but Node 22.15:

```sh
npx -y https://bonfire.sidkhuntia.in/token-bonfire-0.6.0.tgz burn claude
```

`burn claude` (or `burn codex`) runs on its own: it asks the agent for one long story after
another until you press Ctrl+C or the provider says you've reached your limit. It spends your
real quota, and real money on a pay-per-token API key. The agent runs in an empty folder with
tools, hooks and instruction files off (Codex keeps a read-only sandbox). Options after the
name go to the agent, for example `burn claude --model haiku`.

Set how fast it burns with `--rate`, for example `burn claude --rate max`:

| Rate | Agents at once | Extra random words in each prompt |
| --- | --- | --- |
| `low` | 1 | none |
| `medium` (default) | 3 | about 5,000 tokens |
| `high` | 6 | about 20,000 tokens |
| `extra-high` | 10 | about 50,000 tokens |
| `max` | 16 | about 100,000 tokens |

The extra words are random, so they aren't served from the provider's cache. Claude Code
sends each prompt twice, so it burns about double these sizes. `max` runs 16 copies of the
agent, which needs about 2.5 GB of memory, and can run into per-minute rate limits.

To count only the work you do yourself, use `join claude` instead.

Tokens are counted on your computer. Every five seconds the bonfire sends the new token
counts, the agent's name and a random ID kept in `~/.token-bonfire/camper.json`. It never
sends prompts, replies, keys or model names. The site gets your country from Cloudflare and
does not store your address. `bonfire forget` removes you; your tokens stay in your
country's total. Counts are self-reported, so treat the leaderboard as a game.

`bonfire join` with no agent opens the local page and shares whatever you connect to it.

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

## Working on the site

`pnpm dev:site` runs the world fire locally. `pnpm run deploy` runs the tests and ships it to
Cloudflare: a Worker, one Durable Object that holds the totals, and the static page. When the
client changes, raise the version in `package.json`, because npx caches each address, and add the old one to `RETIRED` in
`build.mjs` so commands people copied keep working.
