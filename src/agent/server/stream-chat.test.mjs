import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, afterEach, beforeEach, test } from "node:test";
import { Chat } from "@ai-sdk/react";
import { APICallError, DefaultChatTransport } from "ai";
import { CHAT_RATE_LIMITED } from "../chat-messages.js";

const src = new URL("../../", import.meta.url);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if (specifier.startsWith("@/")) specifier = new URL(`${specifier.slice(2)}.js`, src).href;
    if (context.parentURL?.startsWith(src.href) && specifier.startsWith(".") && !specifier.endsWith(".js")) {
      specifier += ".js";
    }
    const result = next(specifier, context);
    return result.url.startsWith(src.href) && result.url.endsWith(".js") ? { ...result, format: "module" } : result;
  },
});
after(() => hooks.deregister());

const { streamAgentChat } = await import("./stream-chat.js");
const chatUrl = "http://localhost/api/chat";
const environment = {
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  BUG_CHAT_MODE: "live",
  CLOUDFLARE_ACCOUNT_ID: "test-account",
  CLOUDFLARE_AI_GATEWAY_ID: "test-gateway",
  CLOUDFLARE_AI_GATEWAY_TOKEN: "test-token",
  NEXT_PUBLIC_SANITY_PROJECT_ID: "fixture",
  NEXT_PUBLIC_SANITY_DATASET: "test",
};
let previousEnvironment;

beforeEach(() => {
  previousEnvironment = Object.fromEntries(Object.keys(environment).map((key) => [key, process.env[key]]));
  Object.assign(process.env, environment);
});

afterEach(() => {
  for (const [key, value] of Object.entries(previousEnvironment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function chatRequest(signal) {
  return new Request(chatUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      locale: "es",
      messages: [{ id: "test", role: "user", parts: [{ type: "text", text: "Hola" }] }],
    }),
    signal,
  });
}

function mockProvider(t, respond, personality = null) {
  return t.mock.method(globalThis, "fetch", async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.hostname === "fixture.api.sanity.io") {
      assert.equal(url.searchParams.get("perspective"), "published");
      return Response.json({ result: personality });
    }
    assert.equal(url.hostname, "api.cloudflare.com");
    return respond(request);
  });
}

function modelChunk(delta, finishReason = null) {
  const choices = [{ index: 0, delta, finish_reason: finishReason }];
  return `data: ${JSON.stringify({ id: "model-fixture", choices })}\n\n`;
}

test("chat is disabled outside Vercel Production, without live mode or without credentials", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected network request"));

  for (const change of [{ VERCEL_ENV: "preview" }, { BUG_CHAT_MODE: "" }, { CLOUDFLARE_AI_GATEWAY_TOKEN: "" }]) {
    Object.assign(process.env, environment, change);
    assert.equal((await streamAgentChat(chatRequest())).status, 503);
  }

  assert.equal(network.mock.callCount(), 0);
});

test("production live mode streams a reply with the published personality", async (t) => {
  mockProvider(t, async (request) => {
    const body = await request.json();
    const instructions = body.messages.find((message) => message.role === "system")?.content;
    assert.match(instructions, /Personality: Curioso y cercano\./);
    assert.match(instructions, /Answer in Spanish/);
    assert.equal(body.max_tokens, 1024);
    assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
    assert.equal(JSON.parse(request.headers.get("cf-aig-metadata")).source, "bug-production");

    return new Response(modelChunk({ content: "Hola" }) + modelChunk({}, "stop") + "data: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
  }, { personality: "Curioso y cercano." });

  const response = await streamAgentChat(chatRequest());
  assert.equal(response.status, 200);
  assert.match(await response.text(), /"delta":"Hola"/);
});

test("a partial reply retains the length finish reason without exposing reasoning", async (t) => {
  mockProvider(t, () => new Response(
    modelChunk({ reasoning_content: "Private reasoning fixture" })
    + modelChunk({ content: "Respuesta parcial" })
    + modelChunk({}, "length")
    + "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  ));

  const response = await streamAgentChat(chatRequest());
  const stream = await response.text();

  assert.match(stream, /"delta":"Respuesta parcial"/);
  assert.match(stream, /"type":"finish","finishReason":"length"/);
  assert.doesNotMatch(stream, /Private reasoning fixture/);
});

test("Cloudflare rate limiting is reported to the client as a safe stream error", async (t) => {
  mockProvider(t, () => Response.json({ error: { message: "Private upstream details" } }, { status: 429 }));
  const response = await streamAgentChat(chatRequest());
  const stream = await response.text();

  assert.equal(response.status, 200);
  assert.ok(stream.includes(`"errorText":"${CHAT_RATE_LIMITED}"`));
  assert.doesNotMatch(stream, /Private upstream details/);
});

test("the chat transport preserves the Vercel Firewall 429 status", async () => {
  const chat = new Chat({
    transport: new DefaultChatTransport({
      api: chatUrl,
      fetch: async () => new Response("Too Many Requests", { status: 429 }),
    }),
  });
  await chat.sendMessage({ text: "Hola" });

  assert.ok(APICallError.isInstance(chat.error));
  assert.equal(chat.error.statusCode, 429);
});

test("aborting the request cancels the upstream generation after streaming starts", { timeout: 5000 }, async (t) => {
  const abortController = new AbortController();
  const upstreamAborted = Promise.withResolvers();
  mockProvider(t, (request) => new Response(new ReadableStream({
    start(controller) {
      request.signal.addEventListener("abort", () => {
        upstreamAborted.resolve();
        controller.error(request.signal.reason);
      }, { once: true });
      controller.enqueue(new TextEncoder().encode(modelChunk({ content: "Hola" })));
    },
  }), { headers: { "content-type": "text/event-stream" } }));

  const response = await streamAgentChat(chatRequest(abortController.signal));
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let stream = "";
  try {
    while (!stream.includes('"delta":"Hola"')) {
      const { done, value } = await reader.read();
      assert.equal(done, false);
      stream += decoder.decode(value, { stream: true });
    }
    abortController.abort();
    await upstreamAborted.promise;
  } finally {
    abortController.abort();
    await reader.cancel();
  }
});
