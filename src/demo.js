import { setTimeout as sleep } from "node:timers/promises";

const WORDS =
  "const return await function the tests pass now let me read that file first import { useState } from error handling looks right so I will rename it and run the build again if (!user) throw new Error => []; type Props = string | null refactor".split(" ");

const AGENTS = [
  { source: "Claude Code", model: "demo-large", input: 1_800, cacheRead: 64_000, words: 260, pause: 2_500 },
  { source: "Codex", model: "demo-medium", input: 9_000, cacheRead: 21_000, words: 180, pause: 4_000 },
  { source: "OpenCode", model: "demo-small", input: 5_200, cacheRead: 0, words: 320, pause: 3_200 },
];

/** Made-up agents for `bonfire --demo`. Nothing leaves this computer. */
export function runDemo(hearth) {
  AGENTS.forEach(async (agent, index) => {
    await sleep(index * 1_600);
    for (;;) {
      const call = hearth.open(agent);
      const prompt = { input: vary(agent.input), cacheRead: vary(agent.cacheRead), cacheWrite: 0 };
      call.usage({ ...prompt, output: 0 });
      let output = 0;
      for (let word = 0; word < agent.words; word += 3) {
        const text = `${Array.from({ length: 3 }, () => WORDS[Math.floor(Math.random() * WORDS.length)]).join(" ")} `;
        output += Math.ceil(text.length / 4);
        call.text(text);
        await sleep(vary(45));
      }
      call.usage({ ...prompt, output });
      call.close();
      await sleep(vary(agent.pause));
    }
  });
}

const vary = (value) => Math.round(value * (0.6 + Math.random() * 0.8));
