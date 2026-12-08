/**
 * Runs before every unit test file. The owner may keep a model key, a provider choice and a Live sign-in in the environment for real use;
 * a unit test must never see them, so they are set here to the values a clean checkout has. A test that needs one sets it itself.
 */
for (const key of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AI_PROVIDER_LIVE", "LIVE_USERNAME", "LIVE_PASSWORD_HASH", "LIVE_PERSONA_ORDER"]) process.env[key] = "";
process.env.AI_PROVIDER = "mock";
process.env.LIVE_PRODUCTION_ENABLED = "false";
