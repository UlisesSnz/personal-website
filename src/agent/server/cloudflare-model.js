import "server-only";

import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

const modelId = "@cf/zai-org/glm-4.7-flash";

export function getCloudflareChatConfig() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const gatewayId = process.env.CLOUDFLARE_AI_GATEWAY_ID?.trim();
  const apiKey = process.env.CLOUDFLARE_AI_GATEWAY_TOKEN?.trim();

  return accountId && gatewayId && apiKey ? { accountId, gatewayId, apiKey } : null;
}

export function createCloudflareChatModel({ accountId, gatewayId, apiKey }) {
  const cloudflare = createOpenAICompatible({
    name: "cloudflare-ai-gateway",
    baseURL: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1`,
    apiKey,
    includeUsage: true,
    transformRequestBody: (body) => ({
      ...body,
      chat_template_kwargs: { enable_thinking: false },
      parallel_tool_calls: false,
    }),
    headers: {
      "cf-aig-gateway-id": gatewayId,
      "cf-aig-skip-cache": "true",
      "cf-aig-collect-log": "true",
      "cf-aig-collect-log-payload": "false",
    },
  });

  return cloudflare.chatModel(modelId);
}
