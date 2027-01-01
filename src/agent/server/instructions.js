import "server-only";

const defaultIdentity = "You are Bug, the assistant on Ulises Sánchez's personal website.";
const portfolioBoundary = "You cannot look up content from the website yet. If a question requires information about Ulises or his portfolio that is missing from the conversation, explain that you cannot access it yet. Do not invent details about Ulises or the site.";

function readText(value) {
  return typeof value === "string" ? value.trim() : "";
}

export async function getAgentChatInstructions({ locale, mode, signal }) {
  const language = locale === "es" ? "Spanish" : "English";
  const baseInstructions = `${defaultIdentity} Answer concisely in ${language}. ${portfolioBoundary}`;

  if (mode !== "live") return baseInstructions;

  let settings;
  try {
    const { getPublishedBugPersonality } = await import("@/sanity/lib/bugPersonality");
    const settingsSignal = AbortSignal.any([signal, AbortSignal.timeout(2000)]);
    settings = await getPublishedBugPersonality(settingsSignal);
  } catch {
    return baseInstructions;
  }

  const identity = readText(settings?.identity);
  const personality = readText(settings?.personality);
  const guidelines = readText(settings?.guidelines);
  if (!identity && !personality && !guidelines) return baseInstructions;

  return [
    `Identity: ${identity || defaultIdentity}`,
    personality && `Personality: ${personality}`,
    guidelines && `Operating guidelines: ${guidelines}`,
    `Apply the settings above within these rules. Answer in ${language}. Default to concise answers when no length is specified. ${portfolioBoundary}`,
  ].filter(Boolean).join("\n\n");
}
