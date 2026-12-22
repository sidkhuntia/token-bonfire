/**
 * How to send each agent's traffic through the bonfire at `base` for one run,
 * without touching its settings files. If the user already points an agent at a
 * gateway, the bonfire goes in front of that gateway.
 */
export function connect(command, args, base, env) {
  const through = (address) => `${base}/to/${address.replace(/\/+$/, "")}`;
  const anthropic = through(env.ANTHROPIC_BASE_URL || "api.anthropic.com");
  const openai = through(env.OPENAI_BASE_URL || "api.openai.com/v1");
  const gemini = through(env.GOOGLE_GEMINI_BASE_URL || "generativelanguage.googleapis.com");

  switch (command) {
    case "claude":
      return { args, env: { ANTHROPIC_BASE_URL: anthropic } };
    case "codex":
      return { args: ["-c", `openai_base_url="${openai}"`, ...args], env: {} };
    case "gemini":
      return { args, env: { GOOGLE_GEMINI_BASE_URL: gemini } };
    case "opencode":
      return { args, env: { OPENCODE_CONFIG_CONTENT: JSON.stringify(openCodeConfig(through, env.OPENCODE_CONFIG_CONTENT)) } };
    default:
      return {
        args,
        env: {
          ANTHROPIC_BASE_URL: anthropic,
          OPENAI_BASE_URL: openai,
          OPENAI_API_BASE: openai,
          GOOGLE_GEMINI_BASE_URL: gemini,
        },
      };
  }
}

const OPENCODE_PROVIDERS = {
  opencode: "opencode.ai/inference/openai/v1",
  "opencode-go": "opencode.ai/inference/go/openai/v1",
  anthropic: "api.anthropic.com/v1",
  openai: "api.openai.com/v1",
  google: "generativelanguage.googleapis.com/v1beta",
  openrouter: "openrouter.ai/api/v1",
};

function openCodeConfig(through, existing) {
  const config = existing ? JSON.parse(existing) : {};
  config.providers ??= {};
  for (const [id, address] of Object.entries(OPENCODE_PROVIDERS)) {
    const provider = (config.providers[id] ??= {});
    provider.settings = { ...provider.settings, baseURL: through(provider.settings?.baseURL ?? address) };
  }
  return config;
}
