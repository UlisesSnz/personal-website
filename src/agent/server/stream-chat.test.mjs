import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, afterEach, beforeEach, test } from "node:test";
import { Chat } from "@ai-sdk/react";
import { APICallError, DefaultChatTransport } from "ai";
import { evaluate, parse } from "groq-js";
import { CHAT_RATE_LIMITED, getChatReplyIssue } from "../chat-messages.js";
import { readStoredChat, storageKey, storeChat } from "../client/chat-storage.js";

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
const { GET: getResumeDownload } = await import("../../app/(app)/[locale]/curriculum/route.js");
const { GET: getCitedResume } = await import("../../app/(app)/[locale]/curriculum/[assetId]/route.js");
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
  SANITY_API_READ_TOKEN: "test-read-token",
  ENGLISH_ENABLED: "false",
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

function chatRequest(signal, { locale = "es", text = "Hola", history = [] } = {}) {
  return new Request(chatUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      locale,
      messages: [...history, { id: "test", role: "user", parts: [{ type: "text", text }] }],
    }),
    signal,
  });
}

function mockProvider(t, respond, personality = null, readContent, route = "other", classify) {
  return t.mock.method(globalThis, "fetch", async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.hostname === "fixture.api.sanity.io") {
      assert.equal(url.searchParams.get("perspective"), "published");
      const query = url.searchParams.get("query");
      if (readContent && !query.includes("bugPersonality")) return readContent(request, query);
      return Response.json({ result: personality });
    }
    assert.equal(url.hostname, "api.cloudflare.com");
    const { parallel_tool_calls: parallelToolCalls, tools, messages } = await request.clone().json();
    const toolName = tools?.[0]?.function.name;
    if (toolName === "classify_turn") {
      assert.equal(tools.length, 1);
      assert.equal(parallelToolCalls, false);
      assert.deepEqual(messages.map(({ role }) => role), ["system", "user"]);
      const latest = messages.at(-1).content;
      const intent = classify ? classify(latest) : { intent: "request", request: latest };
      return intent instanceof Response ? intent : modelToolReply(toolName, "turn-test", [intent]);
    }
    if (toolName === "get_site_context" || toolName === "verify_site_dates") {
      assert.equal(tools.length, 1);
      assert.equal(parallelToolCalls, false);
      const classification = messages.find(({ tool_call_id }) => tool_call_id === "turn-test");
      const { request: approvedRequest } = JSON.parse(classification.content);
      const history = messages.filter(({ role, tool_calls }) => role !== "tool" && !tool_calls);
      const args = typeof route === "function" ? route(history) : route;
      if (args instanceof Response) return args;
      const inputs = (Array.isArray(args) ? args : [args]).map((arg) => {
        const turn = typeof arg === "string" ? { topic: arg } : arg;
        if (toolName === "verify_site_dates") return {
          request: turn.request ?? approvedRequest,
          dates: turn.dates,
          includeProjects: turn.includeProjects ?? turn.topic === "projects",
          resumeOnly: turn.resumeOnly ?? false,
          includeResumeDownload: turn.includeResumeDownload,
        };
        return {
          action: turn.topic === "other" ? "converse" : "lookup",
          request: approvedRequest,
          ...turn,
          topic: turn.topic === "other" ? "none" : turn.topic,
        };
      });
      return modelToolReply(toolName, "site-context-test", inputs);
    }
    return respond(request);
  });
}

function modelChunk(delta, finishReason = null) {
  const choices = [{ index: 0, delta, finish_reason: finishReason }];
  return `data: ${JSON.stringify({ id: "model-fixture", choices })}\n\n`;
}

function modelReply(chunks) {
  return new Response(chunks + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
}

function modelToolReply(name, id, inputs) {
  const toolCalls = inputs.map((input, index) => ({
    index,
    id: index === 0 ? id : `${id}-${index}`,
    type: "function",
    function: { name, arguments: JSON.stringify(input) },
  }));
  return modelReply(modelChunk({ tool_calls: toolCalls }, "tool_calls"));
}

function replyWithTool(t, topic, reply, readContent) {
  t.mock.method(console, "info", () => {});
  const results = [];
  mockProvider(t, async (request) => {
    const { messages } = await request.json();
    const result = messages.find(({ tool_call_id }) => tool_call_id === "site-context-test");
    assert.equal(result.role, "tool");
    results.push(JSON.parse(result.content));
    return modelReply(modelChunk({ content: reply }, "stop"));
  }, null, readContent, topic);
  return results;
}

function queryFixture(documents) {
  return async (request, query) => {
    if (query.includes("text::semanticSimilarity")) {
      return Response.json({ error: { type: "embeddingNotEnabledError" } }, { status: 400 });
    }
    const url = new URL(request.url);
    const params = Object.fromEntries(Array.from(url.searchParams)
      .filter(([key]) => key.startsWith("$"))
      .map(([key, value]) => [key.slice(1), JSON.parse(value)]));
    const dataset = documents.filter(({ _id }) => !_id.startsWith("drafts."));
    const result = await evaluate(parse(query), { dataset, params, perspective: "published" });
    return Response.json({ result: await result.get() });
  };
}

function pendingModelReply(request, onAbort) {
  return new Response(new ReadableStream({
    start(controller) {
      request.signal.addEventListener("abort", () => {
        onAbort?.();
        controller.error(request.signal.reason);
      }, { once: true });
      controller.enqueue(new TextEncoder().encode(modelChunk({ content: "Hola" })));
    },
  }), { headers: { "content-type": "text/event-stream" } });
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
  const outcomeLog = t.mock.method(console, "info", () => {});
  let gatewayRequestId;
  let gatewayBody;
  mockProvider(t, async (request) => {
    gatewayBody = await request.json();
    const metadata = JSON.parse(request.headers.get("cf-aig-metadata"));
    assert.equal(metadata.source, "bug-production");
    gatewayRequestId = metadata.requestId;

    return new Response(modelChunk({ content: "Hola" }) + modelChunk({}, "stop") + "data: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
  }, { identity: "Canario virtual del sitio.", personality: "Curioso y cercano." });

  const history = [
    { id: "u1", role: "user", parts: [{ type: "text", text: "¿Quién eres?" }] },
    { id: "a1", role: "assistant", parts: [{ type: "text", text: "Soy Bug, el canario del sitio." }] },
  ];
  const response = await streamAgentChat(chatRequest(undefined, { history }));
  assert.equal(response.status, 200);
  assert.match(await response.text(), /"delta":"Hola"/);
  const instructions = gatewayBody.messages.find((message) => message.role === "system")?.content;
  assert.match(instructions, /^You are Bug, the virtual canary/);
  assert.match(instructions, /Refer to Ulises and his work in the third person/);
  assert.match(instructions, /Use the first person only for Bug's own actions or capabilities/);
  assert.match(instructions, /Character description: Canario virtual del sitio\./);
  assert.match(instructions, /Personality: Curioso y cercano\./);
  assert.match(instructions, /Answer concisely in Spanish/);
  assert.ok(gatewayBody.messages.some(({ role, content }) => role === "user" && content === "¿Quién eres?"));
  assert.ok(gatewayBody.messages.some(({ role, content }) => role === "assistant" && content === "Soy Bug, el canario del sitio."));
  assert.equal(gatewayBody.max_tokens, 1024);
  assert.equal(gatewayBody.parallel_tool_calls, false);
  assert.deepEqual(gatewayBody.chat_template_kwargs, { enable_thinking: false });
  const outcome = JSON.parse(outcomeLog.mock.calls[0].arguments[0].slice("[Bug chat] ".length));
  assert.equal(outcome.requestId, response.headers.get("x-bug-request-id"));
  assert.equal(outcome.requestId, gatewayRequestId);
  assert.equal(outcome.outcome, "completed");
  assert.ok(outcome.durationMs >= 0);
});

test("classifies reactions and current conversational questions without reopening the conversation's topic", async (t) => {
  t.mock.method(console, "info", () => {});
  process.env.ENGLISH_ENABLED = "true";
  const articleNotice = "Todavía no hay un artículo publicado sobre cómo me construyeron.";
  const history = [
    { id: "topic", role: "user", parts: [{ type: "text", text: "¿Cómo te construyeron?" }] },
    { id: "reply", role: "assistant", parts: [{ type: "text", text: articleNotice }] },
  ];
  const turns = [
    ["es", "Esta bien", "acknowledge", /Aquí estoy si necesitas algo más/],
    ["es", "Bueno, esta bien", "acknowledge", /Aquí estoy si necesitas algo más/],
    ["es", "Con eso me doy por enterado", "acknowledge", /Aquí estoy si necesitas algo más/],
    ["es", "Gracias por explicarme cómo te crearon.", "acknowledge", /Aquí estoy si necesitas algo más/],
    ["es", "👍", "acknowledge", /Aquí estoy si necesitas algo más/],
    ["es", "Llevas mucho tiempo aqui?", "time_on_site", /No tengo una fecha confirmada/],
    ["en", "Much appreciated, that'll do for now", "acknowledge", /I'm here if you need anything else/],
    ["en", "When did you join this website?", "time_on_site", /don't have a confirmed date/],
  ];
  const classify = t.mock.fn((latest) => ({ intent: turns.find(([, text]) => text === latest)[2], request: "" }));
  const network = mockProvider(t, () => assert.fail("A conversational action needs no second model call"), null,
    () => assert.fail("A conversational action needs no content read"),
    () => assert.fail("A conversational action never enters site routing"), classify);

  for (const [locale, text, , expected] of turns) {
    const response = await streamAgentChat(chatRequest(undefined, { locale, text, history }));
    const stream = await response.text();
    assert.equal(response.status, 200);
    assert.match(stream, expected);
    assert.match(stream, /"finishReason":"stop"/);
    assert.doesNotMatch(stream, /source-url|data-recommendation|artículo publicado/);
  }
  assert.equal(classify.mock.callCount(), turns.length);
  assert.equal(network.mock.callCount(), turns.length);
});

test("closing a topic never reaches its site lookup", async (t) => {
  t.mock.method(console, "info", () => {});
  const network = mockProvider(t, () => assert.fail("Unexpected generated reply"), null,
    () => assert.fail("Unexpected Sanity read"), () => assert.fail("Unexpected topic routing"),
    () => ({ intent: "acknowledge", request: "" }));

  const exchanges = [
    ["¿Qué proyectos hizo?", "Hizo el portafolio.", "Eso me aclara lo de los proyectos."],
    ["¿Qué herramientas usa Ulises?", "Usa Next.js.", "Gracias por contarme qué herramientas usa."],
    ["¿Dónde puedo escribirle?", "En la página de contacto.", "Ya sé dónde escribirle, gracias."],
    ["¿Cómo te hicieron?", "Todavía no hay un artículo publicado.", "Bueno, esta bien"],
    ["¿Dónde estudió Ulises?", "Estudió en la universidad.", "Con eso me queda claro lo de sus estudios."],
    ["¿Qué puedo leer sobre Next.js?", "Hay una guía de rutas.", "Me guardo la guía para otro día."],
  ];
  for (const [question, answer, text] of exchanges) {
    const history = [
      { id: "previous-question", role: "user", parts: [{ type: "text", text: question }] },
      { id: "previous-answer", role: "assistant", parts: [{ type: "text", text: answer }] },
    ];
    const stream = await (await streamAgentChat(chatRequest(undefined, { history, text }))).text();
    assert.match(stream, /Aquí estoy si necesitas algo más/);
    assert.doesNotMatch(stream, /source-url|data-recommendation/);
    assert.ok(!stream.includes(answer));
  }
  assert.equal(network.mock.callCount(), exchanges.length);
});

test("acknowledgments use a short tailored reply and fall back when it contains facts", async (t) => {
  t.mock.method(console, "info", () => {});
  const replies = new Map([
    ["Bueno, está bien", "Perfecto, aquí ando si necesitas algo."],
    ["Vale, gracias Bug", "¡De nada! Fue un gusto ayudarte."],
    ["Nos vemos", "Sensa Vision nació en 2020."],
  ]);
  const network = mockProvider(t, () => assert.fail("Unexpected second model call"), null,
    () => assert.fail("A courtesy reply must not read Sanity"), () => assert.fail("Unexpected lookup"),
    (text) => ({ intent: "acknowledge", request: "", reply: replies.get(text) }));

  for (const [text, expected] of [
    ["Bueno, está bien", /Perfecto, aquí ando/],
    ["Vale, gracias Bug", /Fue un gusto ayudarte/],
    ["Nos vemos", /Aquí estoy si necesitas algo más/],
  ]) {
    const history = [{ id: "a", role: "assistant", parts: [{ type: "text", text: "Todavía no hay un artículo publicado." }] }];
    const stream = await (await streamAgentChat(chatRequest(undefined, { text, history }))).text();
    assert.match(stream, expected);
    assert.doesNotMatch(stream, /source-url|2020|artículo publicado/);
  }
  assert.equal(network.mock.callCount(), 3);
});

test("a declined recommendation and an acknowledgment leave a new contact request in control", async (t) => {
  t.mock.method(console, "info", () => {});
  const readContent = t.mock.fn(() => assert.fail("Contact requires no Sanity lookup"));
  const text = "No quiero que me recomiendes proyectos. Gracias. ¿Dónde puedo contactar a Ulises?";
  const request = "donde puedo contactar a Ulises";
  mockProvider(t, () => assert.fail("Contact has a server reply"), null, readContent,
    () => ({ topic: "contact", request: "¿Dónde puedo contactar a Ulises?" }),
    () => ({ intent: "request", request }));

  const stream = await (await streamAgentChat(chatRequest(undefined, { text }))).text();
  assert.match(stream, /correo público/);
  assert.match(stream, /"url":"\/es\/contact"/);
  assert.doesNotMatch(stream, /data-recommendation/);
  assert.equal(readContent.mock.callCount(), 0);
});

test("a new portfolio question can leave the preceding recommendation behind", async (t) => {
  t.mock.method(console, "info", () => {});
  const history = [{ id: "recommendation", role: "user", parts: [{ type: "text", text: "Recomiéndame artículos de Next.js." }] }];
  const text = "Ya no quiero recomendaciones sobre Next.js. ¿Y proyectos?";
  const portfolio = { _id: "portfolio", _type: "project", name: "Portafolio", slug: { current: "portafolio" }, readyToPublish: true };
  mockProvider(t, () => modelReply(modelChunk({ content: "Ulises hizo el Portafolio." }, "stop")), null,
    queryFixture([portfolio]), "projects", () => ({ intent: "request", request: "¿Y proyectos?" }));

  const stream = await (await streamAgentChat(chatRequest(undefined, { history, text }))).text();
  assert.match(stream, /"type":"source-url","sourceId":"\/es\/projects\/portafolio"/);
  assert.doesNotMatch(stream, /data-recommendation/);
});

test("missing or invalid intent and routing calls fall back without looking up site content", async (t) => {
  t.mock.method(console, "info", () => {});
  const useRequest = { intent: "request", request: "¿Qué tecnologías usa?" };
  const cases = [
    ["missing intent tool call", () => modelReply(modelChunk({ content: "Internal classification text" }, "stop"))],
    ["intent without required request", () => ({ intent: "acknowledge" })],
    ["conflicting intents", () => modelToolReply("classify_turn", "turn-test", [useRequest, { intent: "acknowledge", request: "" }])],
    ["out-of-stage lookup", () => modelToolReply("get_site_context", "early-lookup", [{ action: "lookup", topic: "technologies", request: useRequest.request }])],
    ["missing routing tool call", () => useRequest, () => modelReply(modelChunk({ content: "Internal routing text" }, "stop"))],
    ["different request", () => useRequest, { topic: "construction", request: "¿Cómo te crearon?" }],
    ["incompatible fields", () => useRequest, { topic: "technologies", contentType: "article" }],
  ];
  for (const [label, classify, route] of cases) {
    await t.test(label, async (subtest) => {
      mockProvider(subtest, () => assert.fail("Unexpected generated reply"), null,
        () => assert.fail("Invalid input cannot read Sanity"), route, classify);
      const response = await streamAgentChat(chatRequest(undefined, { text: useRequest.request }));
      const stream = await response.text();
      assert.match(stream, /¿Qué te gustaría saber sobre el sitio\?/);
      assert.match(stream, /"finishReason":"stop"/);
      assert.doesNotMatch(stream, /Internal (classification|routing) text|article_pending|source-url|data-recommendation|"type":"error"/);
    });
  }
});

test("a stale construction tool choice only reads the article for a new request about Bug", async (t) => {
  const articleNotice = "Todavía no hay un artículo publicado en español sobre cómo me construyeron.";
  const history = [
    { id: "topic", role: "user", parts: [{ type: "text", text: "¿Cómo te construyeron?" }] },
    { id: "first-reply", role: "assistant", parts: [{ type: "text", text: articleNotice }] },
    { id: "ack", role: "user", parts: [{ type: "text", text: "Esta bien" }] },
    { id: "repeated-reply", role: "assistant", parts: [{ type: "text", text: articleNotice }] },
  ];
  const readArticle = t.mock.fn((_, query) => {
    assert.match(query, /text::semanticSimilarity/);
    return Response.json({ result: [] });
  });
  const route = (messages) => {
    assert.ok(messages.some(({ role, content }) => role === "assistant" && content === articleNotice));
    const text = messages.at(-1).content;
    const request = text.startsWith("¿Y") ? text : "¿Cómo te construyeron?";
    return { action: "lookup", topic: "construction", request };
  };
  const generateReply = t.mock.fn(() => assert.fail("These outcomes already have a server reply"));
  mockProvider(t, generateReply, null, readArticle, route, (text) => ({
    intent: "request",
    request: text.endsWith("¿Qué tecnologías usa Ulises?") ? "¿Qué tecnologías usa Ulises?" : text,
  }));

  for (const text of [
    "Comprendido, ya quedó claro el asunto.",
    "Gracias por explicarme cómo te crearon. ¿Qué tecnologías usa Ulises?",
  ]) {
    const response = await streamAgentChat(chatRequest(undefined, { text, history }));
    const stream = await response.text();
    assert.match(stream, /¿Qué te gustaría saber sobre el sitio\?/);
    assert.doesNotMatch(stream, /Todavía no hay un artículo publicado|source-url/);
  }
  assert.equal(readArticle.mock.callCount(), 0);

  for (const text of ["¿Y qué librerías usaron?", "¿Y ya publicaron el artículo?"]) {
    const response = await streamAgentChat(chatRequest(undefined, { text, history }));
    assert.match(await response.text(), /Todavía no hay un artículo publicado/, text);
  }
  assert.equal(readArticle.mock.callCount(), 2);
  assert.equal(generateReply.mock.callCount(), 0);
});

test("project sources match the public list and tool output stays on the server", async (t) => {
  const result = replyWithTool(t, "projects", "Ulises hizo el Portafolio.", queryFixture([
    { _id: "portfolio", _type: "project", name: "Portafolio", slug: { current: "portafolio" }, readyToPublish: true },
    { _id: "hidden", _type: "project", name: "Oculto", slug: { current: "oculto" }, indexPage: true, hideFromProjects: true },
    { _id: "legacy-hidden", _type: "project", name: "Oculto anterior", slug: { current: "anterior" }, readyToPublish: true, showInProjects: false },
    { _id: "unlisted", _type: "project", name: "Fuera del listado", slug: { current: "fuera" }, indexPage: false, readyToPublish: true },
    { _id: "drafts.future", _type: "project", name: "Borrador", slug: { current: "borrador" }, indexPage: true },
    { _id: "english", _type: "project", name: "English", slug: { current: "english" }, language: "en", indexPage: true },
  ]));

  const request = chatRequest(undefined, { text: "¿Qué proyectos ha hecho Ulises?" });
  request.headers.set("cookie", "__prerender_bypass=preview-test");
  const response = await streamAgentChat(request);
  const stream = await response.text();

  assert.deepEqual(result[0].projects.map(({ title }) => title), ["Portafolio"]);
  assert.match(stream, /"type":"source-url","sourceId":"\/es\/projects\/portafolio"/);
  assert.match(stream, /"delta":"Ulises hizo el Portafolio\."/);
  assert.doesNotMatch(stream, /"type":"tool-|site-context-test/);
});

test("skills come from the public profile and cite the About page", async (t) => {
  const result = replyWithTool(t, "technologies", "Trabaja con Next.js.", queryFixture([
    { _id: "profile", _type: "profile", language: "es", skillSections: [
      { title: "Frontend", skills: ["Next.js"] },
      { title: "Vacía", skills: [" "] },
    ] },
  ]));
  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Qué herramientas usa para desarrollar?" }));
  assert.match(await response.text(), /"url":"\/es\/about"/);
  assert.deepEqual(result[0].skills, [{ title: "Frontend", items: ["Next.js"] }]);
});

test("a request for follow-up questions keeps the factual technology answer ahead of conversation starters", async (t) => {
  t.mock.method(console, "info", () => {});
  process.env.ENGLISH_ENABLED = "true";
  const profile = { _id: "profile", _type: "profile", language: "es", skillSections: [
    { title: "Frontend", skills: ["Next.js"] },
  ] };
  const readContent = t.mock.fn(queryFixture([profile, { ...profile, _id: "profile-en", language: "en" }]));
  const generateReply = t.mock.fn(() => assert.fail("The verified skills and follow-up questions are rendered together on the server"));
  mockProvider(t, generateReply, null, readContent, "technologies");

  for (const [locale, text, nextQuestion] of [
    ["es", "¿Con qué tecnologías trabaja Ulises? Para terminar, sugiere qué más puedo preguntarte acerca del sitio.", "¿En qué proyectos ha usado estas tecnologías?"],
    ["es", "¿Qué lenguajes de programación usa Ulises? Sugiere algunas preguntas sobre sus proyectos.", "¿En qué proyectos ha usado estas tecnologías?"],
    ["en", "What technologies does Ulises use? Suggest some questions I can ask next.", "Which projects has he used these technologies in?"],
  ]) {
    const response = await streamAgentChat(chatRequest(undefined, { locale, text }));
    const stream = await response.text();
    assert.match(stream, /"finishReason":"stop"/);
    assert.ok(stream.includes(`"url":"/${locale}/about"`));
    assert.doesNotMatch(stream, /data-recommendation/);
    assert.ok(stream.indexOf("Next.js") >= 0 && stream.indexOf("Next.js") < stream.indexOf(nextQuestion));
  }
  assert.equal(readContent.mock.callCount(), 3);
  assert.equal(generateReply.mock.callCount(), 0);
});

test("parallel tool calls reuse the selected context and cannot read another topic", async (t) => {
  const readContent = t.mock.fn(queryFixture([
    { _id: "portfolio", _type: "project", name: "Portafolio", slug: { current: "portafolio" }, readyToPublish: true },
  ]));
  let contexts;
  mockProvider(t, async (request) => {
    const { messages } = await request.json();
    contexts = Object.fromEntries(messages.filter(({ role }) => role === "tool")
      .map(({ tool_call_id, content }) => [tool_call_id, JSON.parse(content)]));
    return modelReply(modelChunk({ content: "Ulises hizo el Portafolio." }, "stop"));
  }, null, readContent, ["projects", "technologies", "projects"]);

  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Qué proyectos ha hecho Ulises?" }));
  const stream = await response.text();

  assert.equal(readContent.mock.callCount(), 1);
  assert.deepEqual(contexts["site-context-test-1"], { topic: "technologies", status: "context_already_selected" });
  assert.deepEqual(contexts["site-context-test-2"], contexts["site-context-test"]);
  assert.equal([...stream.matchAll(/"type":"source-url"/g)].length, 1);
  assert.match(stream, /"url":"\/es\/projects\/portafolio"/);
  assert.doesNotMatch(stream, /context_already_selected/);
});

test("contact cites the site's contact form and email page without another Sanity read", async (t) => {
  const result = replyWithTool(t, "contact", "El correo y el formulario están en Contacto.", () => {
    assert.fail("Contact does not read Sanity content");
  });
  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Dónde puedo escribirle a Ulises?" }));
  const stream = await response.text();
  assert.match(stream, /"url":"\/es\/contact"/);
  assert.match(stream, /correo público y un formulario/);
  assert.match(stream, /"finishReason":"stop"/);
  assert.equal(result.length, 0);
});

test("construction discovers the published article automatically through keyword search when embeddings are disabled", async (t) => {
  const article = {
    _id: "bug-post",
    _type: "article",
    name: "Una idea para mi portafolio",
    slug: { current: "una-idea-para-mi-portafolio" },
    readyToPublish: false,
    description: [{ _type: "block", children: [{ _type: "span", text: "Construí a Bug, la mascota virtual, con sprites." }] }],
  };
  const unrelatedArticle = {
    _id: "react-bug",
    _type: "article",
    name: "Cómo corregí un bug en React",
    slug: { current: "bug-en-react" },
    readyToPublish: true,
  };
  const result = replyWithTool(t, "construction", "Sobre mi creación.", queryFixture([article, unrelatedArticle]));

  async function ask() {
    const response = await streamAgentChat(chatRequest(undefined, { text: "Entiendo, gracias. ¿Cómo te construyeron?" }));
    return response.text();
  }

  const pending = await ask();
  assert.match(pending, /Todavía no hay un artículo publicado/);
  assert.doesNotMatch(pending, /source-url/);
  article.readyToPublish = true;
  assert.match(await ask(), /"url":"\/es\/blog\/una-idea-para-mi-portafolio"/);
  assert.equal(result.at(-1).article.body, "Construí a Bug, la mascota virtual, con sprites.");
  article.slug.current = "la-creacion-de-bug";
  assert.match(await ask(), /"url":"\/es\/blog\/la-creacion-de-bug"/);
  article._id = "drafts.bug-post";
  const withdrawn = await ask();
  assert.match(withdrawn, /Todavía no hay un artículo publicado/);
  assert.doesNotMatch(withdrawn, /source-url/);
});

test("construction checks the content of ranked semantic results before citing one", async (t) => {
  const result = replyWithTool(t, "construction", "Hice un canario con sprites.", (request, query) => {
    assert.match(query, /text::semanticSimilarity\(\$intent\)/);
    assert.match(query, /_type == "article"/);
    assert.match(query, /coalesce\(readyToPublish, false\)/);
    assert.equal(JSON.parse(new URL(request.url).searchParams.get("$locale")), "es");
    assert.deepEqual(JSON.parse(new URL(request.url).searchParams.get("$types")), ["article"]);
    return Response.json({ result: [
      { name: "Cómo arreglar un bug", slug: "arreglar-un-bug", body: "Implementa las correcciones según la documentación." },
      { name: "Un pájaro para mi web", slug: "un-pajaro-para-mi-web", body: "Hice un canario animado para mi sitio personal con sprites." },
    ] });
  });

  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Cómo se creó esta mascota?" }));
  const stream = await response.text();
  assert.match(stream, /"url":"\/es\/blog\/un-pajaro-para-mi-web"/);
  assert.doesNotMatch(stream, /arreglar-un-bug/);
  assert.equal(result[0].article.title, "Un pájaro para mi web");
});

const nextPost = {
  _id: "next-blog",
  _type: "article",
  name: "Una guía de Next.js",
  slug: { current: "guia-next" },
  shortDescription: "Explica cómo organizar las rutas de una app de Next.js.",
  readyToPublish: true,
};
const nextProject = {
  _id: "next-project",
  _type: "project",
  name: "Portafolio con Next.js",
  slug: { current: "portafolio-next" },
  shortDescription: "Un portafolio construido con Next.js y Sanity.",
  indexPage: true,
};

test("site search projection indexes the public types and omits hidden, draft and unrelated content", async () => {
  const projection = parse(readFileSync(new URL("../../../scripts/site-search-embeddings.groq", import.meta.url), "utf8"));
  const project = async (document) => (await evaluate(projection, { root: document })).get();

  assert.equal((await project(nextPost)).name, nextPost.name);
  assert.equal((await project(nextProject)).name, nextProject.name);
  assert.equal((await project({ _type: "profile", _id: "profile", fullName: "Ulises", resumeURL: "unused" })).fullName, "Ulises");
  assert.equal((await project({ _type: "job", _id: "job", jobTitle: "Developer" })).jobTitle, "Developer");
  assert.equal((await project({ _type: "education", _id: "school", studyCenter: "Universidad" })).studyCenter, "Universidad");
  for (const document of [
    { ...nextPost, _id: "drafts.next-blog" },
    { ...nextPost, _id: "versions.release.next-blog" },
    { ...nextPost, readyToPublish: false },
    { ...nextProject, indexPage: false },
    { ...nextProject, hideFromProjects: true },
    { ...nextProject, indexPage: undefined, readyToPublish: true, showInProjects: false },
    { _type: "comment", _id: "comment", description: "Comment" },
  ]) assert.deepEqual(await project(document), {});
});

test("recommendations follow the requested type and use the current URL and excerpt", async (t) => {
  const project = { ...nextProject, slug: { ...nextProject.slug } };
  const hidden = { ...nextProject, _id: "hidden-project", slug: { current: "hidden" }, hideFromProjects: true };
  const english = { ...nextPost, _id: "english-post", slug: { current: "in-english" }, language: "en" };
  replyWithTool(t, (messages) => messages.at(-1).content.includes("¿Y proyectos?")
    ? { topic: "projects" }
    : { topic: "recommendations", query: "rutas en Next.js", contentType: "article" },
  "Unused", queryFixture([nextPost, project, hidden, english]));

  const text = "Recomiéndame posts sobre rutas en Next.js";
  const first = await streamAgentChat(chatRequest(undefined, { text }));
  const postStream = await first.text();
  assert.match(postStream, /"type":"data-recommendation","id":"\/es\/blog\/guia-next"/);
  assert.match(postStream, /Explica cómo organizar las rutas/);
  assert.doesNotMatch(postStream, /portafolio-next|in-english|tool-input/);

  const history = [{ id: "first", role: "user", parts: [{ type: "text", text }] }];
  project.slug.current = "nuevo-portafolio";
  project.shortDescription = "Cómo organicé las rutas con Next.js y Sanity.";
  const second = await streamAgentChat(chatRequest(undefined, { text: "¿Y proyectos?", history }));
  const projectStream = await second.text();
  assert.match(projectStream, /"type":"data-recommendation","id":"\/es\/projects\/nuevo-portafolio"/);
  assert.match(projectStream, /Cómo organicé las rutas/);
  assert.doesNotMatch(projectStream, /hidden|guia-next|portafolio-next/);

  project.hideFromProjects = true;
  const removed = await streamAgentChat(chatRequest(undefined, { text: "¿Y proyectos?", history }));
  const removedStream = await removed.text();
  assert.match(removedStream, /No encontré una recomendación clara/);
  assert.doesNotMatch(removedStream, /data-recommendation/);
});

test("recommendation links and reasons come from the published document", async (t) => {
  const invalid = { ...nextPost, _id: "invalid", slug: { current: "//example.net" } };
  const results = replyWithTool(t, { topic: "recommendations", query: "Next.js", contentType: "article" },
    "An unrelated model-written reason.", queryFixture([nextPost, invalid]));
  const response = await streamAgentChat(chatRequest(undefined, { text: "Recomiéndame posts sobre Next.js" }));
  const stream = await response.text();
  assert.match(stream, /"id":"\/es\/blog\/guia-next"/);
  assert.ok(stream.includes(nextPost.shortDescription));
  assert.doesNotMatch(stream, /example\.net|model-written/);
  assert.equal(results.length, 0);
});

test("semantic candidates with no evidence of the requested topic do not become recommendations", async (t) => {
  const result = replyWithTool(t, { topic: "recommendations", query: "reparación submarinos Mojave", contentType: "article" }, "Unused",
    (request) => {
      const params = new URL(request.url).searchParams;
      assert.equal(JSON.parse(params.get("$alias")), "");
      return Response.json({ result: [{
        _type: "article", slug: "guia-next", name: nextPost.name, shortDescription: nextPost.shortDescription,
      }] });
    });
  const response = await streamAgentChat(chatRequest(undefined, { text: "Recomiéndame posts sobre reparación de submarinos en Mojave." }));
  const stream = await response.text();
  assert.match(stream, /No encontré una recomendación clara/);
  assert.doesNotMatch(stream, /data-recommendation/);
  assert.equal(result.length, 0);
});

test("a factual About answer reads the published education section and cites About only", async (t) => {
  const results = replyWithTool(t, { topic: "about", section: "education" }, "Estudió en la universidad.", queryFixture([
    { _id: "edu", _type: "education", name: "Informática", studyCenter: "Universidad", years: { startYear: 2016, endYear: 2020 } },
    nextPost,
  ]));

  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Dónde estudió Ulises?" }));
  const stream = await response.text();
  assert.match(stream, /"type":"source-url","sourceId":"\/es\/about"/);
  assert.doesNotMatch(stream, /data-recommendation/);
  assert.equal(results[0].about.education[0].studyCenter, "Universidad");
  assert.deepEqual(results[0].about.education[0].years, { startYear: 2016, endYear: 2020 });
});

test("a topical About answer keeps its citation separate from one relevant example", async (t) => {
  const results = replyWithTool(t, { topic: "about", section: "theme", query: "Next.js" }, "Utiliza Next.js.", queryFixture([
    { _id: "profile", _type: "profile", fullName: "Ulises", skillSections: [{ title: "Frontend", skills: ["Next.js"] }] },
    nextProject,
    nextPost,
  ]));
  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Qué experiencia tiene Ulises con Next.js?" }));
  const stream = await response.text();
  assert.match(stream, /"type":"source-url","sourceId":"\/es\/about"/);
  assert.equal([...stream.matchAll(/"type":"data-recommendation"/g)].length, 1);
  assert.match(stream, /Ulises incluye Next\.js entre sus habilidades/);
  assert.equal(results.length, 0);
});

const resumeAsset = (hash) => ({
  _type: "sanity.fileAsset", _id: `file-${hash}-pdf`, mimeType: "application/pdf", size: 500,
  url: `https://cdn.sanity.io/files/fixture/test/${hash}.pdf`,
});
const biography = "A finales de 2024 cofundé Triddi, un negocio de impresión 3D, y en 2026 fundé Sensa Vision, una plataforma de cartelería digital.";
const triddi = { entity: "Triddi", event: "founding" };
const sensa = { entity: "Sensa Vision", event: "founding" };

function resumeFixture(bio, resumeText) {
  const file = resumeAsset("aa11");
  const profile = {
    _id: "profile", _type: "profile", language: "es", fullName: "Ulises Sánchez", resumeURL: { asset: { _type: "reference", _ref: file._id } },
    fullBiography: [{ _type: "block", children: [{ _type: "span", text: bio }] }],
  };
  const index = { _id: `bugResume.es.${file._id}`, _type: "bugResume", assetId: file._id, pages: [{ page: 1, text: resumeText }] };
  return { profile, file, index };
}

test("verifies dates for both companies alongside projects and attributes a conflicting résumé date", async (t) => {
  t.mock.method(console, "info", () => {});
  const { profile, file, index } = resumeFixture(biography, "En 2027 fundé Sensa Vision. En 2020 trabajé en otra empresa.");
  const portfolio = { _id: "portfolio", _type: "project", name: "Portafolio", slug: { current: "portafolio" }, readyToPublish: true };
  const job = { _id: "job", _type: "job", name: "Sensa Vision", years: { startYear: 2021 } };
  const read = t.mock.fn(queryFixture([profile, file, index, portfolio, job]));
  mockProvider(t, () => assert.fail("Dates are rendered from evidence"), null, read,
    { topic: "projects", dates: [triddi, sensa] });

  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Qué proyectos hizo Ulises y cuándo fundó Triddi y Sensa Vision?" }));
  const stream = await response.text();
  assert.match(stream, /Triddi.*finales de 2024/);
  assert.match(stream, /Sensa Vision.*2026.*Sobre mí.*2027.*Currículum/);
  assert.match(stream, /"url":"\/es\/projects\/portafolio"/);
  assert.match(stream, /"url":"\/es\/about"/);
  assert.match(stream, /"url":"\/es\/curriculum\/file-aa11-pdf"/);
  assert.doesNotMatch(stream, /2020|2021/);
  assert.equal(read.mock.callCount(), 3);
});

test("the date follow-up rectifies 2020 with current evidence and omits unrelated or inferred dates", async (t) => {
  t.mock.method(console, "info", () => {});
  const { profile, file } = resumeFixture(biography, "");
  const history = [{ id: "prior", role: "assistant", parts: [{ type: "text", text: "Sensa Vision inició en 2020." }] }];
  mockProvider(t, () => assert.fail("The server can render the rectification"), null, queryFixture([profile, file]),
    { topic: "about", dates: [sensa], verify: true });
  const response = await streamAgentChat(chatRequest(undefined, { text: "¿De dónde obtuviste que Sensa Vision inició en 2020?", history }));
  const stream = await response.text();
  assert.match(stream, /No encontré respaldo para el \*\*2020\*\*/);
  assert.match(stream, /Sensa Vision.*2026.*Sobre mí/);
  assert.match(stream, /"url":"\/es\/about"/);
  assert.doesNotMatch(stream, /2024|2025|Triddi/);
});

test("rectifying two dates addresses the year claimed for each company", async (t) => {
  t.mock.method(console, "info", () => {});
  const { profile, file } = resumeFixture(biography, "");
  const history = [{ id: "prior", role: "assistant", parts: [{ type: "text", text: "Sensa Vision fue fundada en 2026 y Triddi en 2021." }] }];
  mockProvider(t, () => assert.fail("Dates use the verified excerpts"), null, queryFixture([profile, file]),
    { topic: "about", dates: [sensa, triddi] });
  const text = "¿De dónde sacaste que Sensa Vision se fundó en 2026 y Triddi en 2021?";
  const stream = await (await streamAgentChat(chatRequest(undefined, { text, history }))).text();
  assert.match(stream, /Sensa Vision.*2026.*Sobre mí/);
  assert.match(stream, /No encontré respaldo para el \*\*2021\*\* que mencioné antes \(Triddi\)/);
  assert.match(stream, /Triddi.*2024.*Sobre mí/);
  assert.doesNotMatch(stream, /No encontré respaldo para el \*\*2026/);
});

test("negative and tentative founding dates do not become cited facts", async (t) => {
  t.mock.method(console, "info", () => {});
  const { profile, file, index } = resumeFixture("No fundé Sensa Vision en 2020. En 2026 fundé Sensa Vision.",
    "Si Sensa Vision se fundó en 2025, el dato todavía está por confirmar.");
  mockProvider(t, () => assert.fail("Dates use the verified excerpts"), null, queryFixture([profile, file, index]),
    { topic: "about", dates: [sensa] });
  const stream = await (await streamAgentChat(chatRequest(undefined, { text: "¿Cuándo fundó Sensa Vision?" }))).text();
  assert.match(stream, /Sensa Vision.*2026.*Sobre mí/);
  assert.doesNotMatch(stream, /2020|2025|\/es\/curriculum/);
});

test("an explicit employment range in the résumé can disagree with the published job start", async (t) => {
  t.mock.method(console, "info", () => {});
  const { profile, file, index } = resumeFixture(biography,
    "EXPERIENCIA LABORAL\nSensa Vision | Desarrollador de software | 2021 – 2023");
  const job = { _id: "job", _type: "job", name: "Sensa Vision", years: { startYear: 2020, endYear: 2023 } };
  mockProvider(t, () => assert.fail("Employment dates are rendered by the server"), null, queryFixture([profile, file, index, job]),
    { topic: "about", dates: [{ entity: "Sensa Vision", event: "employment_start" }] });
  const stream = await (await streamAgentChat(chatRequest(undefined, { text: "¿En qué año empezó a trabajar Ulises en Sensa Vision?" }))).text();
  assert.match(stream, /Inicio del empleo.*2020.*Sobre mí.*2021.*Currículum/);
  assert.match(stream, /"url":"\/es\/curriculum\/file-aa11-pdf"/);
  assert.doesNotMatch(stream, /2026/);
});

test("an incomplete answer retains verified dates and excludes dates attached to a different event", async (t) => {
  t.mock.method(console, "info", () => {});
  const { profile, file, index } = resumeFixture("En 2020 trabajé por mi cuenta y años más tarde fundé Triddi. En 2026, Ulises fundó Sensa Vision.", "Triddi: inicio de empleo en 2021.");
  mockProvider(t, () => assert.fail("The server can render available dates"), null, queryFixture([profile, file, index]),
    { topic: "about", dates: [triddi, sensa] });
  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Cuándo fundó Triddi y Sensa Vision?" }));
  const stream = await response.text();
  assert.match(stream, /No encontré una fecha confirmada para \*\*Triddi/);
  assert.match(stream, /Sensa Vision.*2026/);
  assert.match(stream, /"url":"\/es\/about"/);
  assert.doesNotMatch(stream, /2020|2021|"url":"\/es\/curriculum"/);
});

test("a general project answer cannot stream an unsupported year copied from history or split across chunks", async (t) => {
  t.mock.method(console, "info", () => {});
  const history = [{ id: "prior", role: "assistant", parts: [{ type: "text", text: "Ulises trabajó en Sensa Vision y en impresión 3D." }] }];
  const portfolio = { _id: "portfolio", _type: "project", name: "Portafolio", slug: { current: "portafolio" }, readyToPublish: true };
  mockProvider(t, () => modelReply(modelChunk({ content: "Fundó Sensa Vision en 20" }) + modelChunk({ content: "20." }, "stop")),
    null, queryFixture([portfolio]), "projects");
  const response = await streamAgentChat(chatRequest(undefined, { history, text: "¿Qué proyectos ha hecho Ulises?" }));
  const stream = await response.text();
  assert.doesNotMatch(stream, /2020|"delta":"20"/);
  assert.match(stream, /un año sin confirmar/);
});

test("streaming preserves a published resolution and a version number", async (t) => {
  t.mock.method(console, "info", () => {});
  const portfolio = { _id: "p", _type: "project", name: "Portafolio", slug: { current: "portafolio" }, readyToPublish: true,
    shortDescription: "Resolución 1920 × 1080 en la versión 2024.1." };
  mockProvider(t, () => modelReply(modelChunk({ content: "La ficha dice que la resolución está en 19" })
    + modelChunk({ content: "20 × 1080 en la versión 2024.1." }, "stop")), null, queryFixture([portfolio]), "projects");
  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Qué resolución usa el proyecto del portafolio?" }));
  const text = (await response.text()).split("\n").filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6))).filter((part) => part.type === "text-delta").map((part) => part.delta).join("");
  assert.match(text, /1920 × 1080.*2024\.1/);
  assert.doesNotMatch(text, /sin confirmar/);
});

test("the published résumé can supply the only evidence or be shared from a follow-up", async (t) => {
  t.mock.method(console, "info", () => {});
  const { profile, file, index } = resumeFixture("Ulises desarrolla software.", "En el programa Orbit diseñó un sensor para cultivos.");
  const read = queryFixture([profile, file, index]);
  mockProvider(t, () => assert.fail("The résumé can be served with a verified excerpt or download"), null, read, (messages) =>
    messages.at(-1).content === "¿Me lo compartes?" ? { topic: "about", section: "resume" }
      : messages.at(-1).content.includes("descargar") ? { topic: "contact" }
      : { topic: "about", section: "resume", query: "Orbit" });
  const response = await streamAgentChat(chatRequest(undefined, { text: "¿En qué consistió el programa Orbit de Ulises?" }));
  const evidence = await response.text();
  assert.match(evidence, /diseñó un sensor/);
  assert.match(evidence, /"url":"\/es\/curriculum\/file-aa11-pdf"/);
  assert.doesNotMatch(evidence, /"url":"\/es\/about"/);

  const history = [{ id: "r", role: "assistant", parts: [{ type: "text", text: "La información aparece en el currículum de Ulises." }] }];
  const followUp = await streamAgentChat(chatRequest(undefined, { history, text: "¿Me lo compartes?" }));
  assert.match(await followUp.text(), /descargar el currículum.*\n[\s\S]*"url":"\/es\/curriculum"/);
  const direct = await streamAgentChat(chatRequest(undefined, { text: "¿Dónde puedo descargar el currículum de Ulises?" }));
  assert.match(await direct.text(), /descargar el currículum.*\n[\s\S]*"url":"\/es\/curriculum"/);
});

test("a download with a courtesy prefix or a project question keeps each requested action", async (t) => {
  t.mock.method(console, "info", () => {});
  const { profile, file } = resumeFixture(biography, "");
  const portfolio = { _id: "p", _type: "project", name: "Portafolio", slug: { current: "portafolio" }, readyToPublish: true };
  const read = t.mock.fn(queryFixture([profile, file, portfolio]));
  mockProvider(t, () => assert.fail("The response is based on verified links and the list"), null, read, (messages) =>
    messages.at(-1).content.includes("proyectos") ? { topic: "about", section: "all", includeProjects: true } : { topic: "contact" });

  const mix = "¿Dónde puedo descargar el currículum de Ulises y qué proyectos ha hecho?";
  const stream = await (await streamAgentChat(chatRequest(undefined, { text: mix }))).text();
  assert.match(stream, /"url":"\/es\/curriculum"/);
  assert.match(stream, /"url":"\/es\/projects\/portafolio"/);
  assert.equal(read.mock.callCount(), 2);
  const courteous = await (await streamAgentChat(chatRequest(undefined, { text: "Cuando puedas, compárteme el currículum de Ulises." }))).text();
  assert.match(courteous, /"url":"\/es\/curriculum"/);
  assert.equal(read.mock.callCount(), 3);
});

test("a date and download share a single consultation and return partial results if projects fail", async (t) => {
  t.mock.method(console, "info", () => {});
  const { profile, file } = resumeFixture(biography, "");
  const read = queryFixture([profile, file]);
  mockProvider(t, () => assert.fail("Date and download render from site evidence"), null, (request, query) =>
    query.includes("hideFromProjects") ? Response.json({ error: { message: "Unavailable" } }, { status: 400 }) : read(request, query),
  { topic: "projects", dates: [{ ...sensa, entity: "Ulises Sensa Vision y Triddi" }] });
  const text = "¿Qué proyectos hizo Ulises, cuándo fundó Ulises Sensa Vision y Triddi y dónde descargo el currículum?";
  const stream = await (await streamAgentChat(chatRequest(undefined, { text }))).text();
  assert.match(stream, /No pude confirmar el listado.*Sensa Vision.*2026/s);
  assert.match(stream, /Triddi.*2024/);
  assert.match(stream, /"url":"\/es\/about"/);
  assert.match(stream, /"url":"\/es\/curriculum"/);
  assert.doesNotMatch(stream, /Ulises Sensa Vision|"url":"\/es\/projects\//);
});

test("the stable résumé route follows a replaced file and ignores a draft or missing locale", async (t) => {
  const { profile, file } = resumeFixture("", "");
  const nextFile = resumeAsset("bb22");
  const draft = { ...profile, _id: "drafts.profile", resumeURL: { asset: { _ref: nextFile._id } } };
  const read = queryFixture([profile, file, draft, nextFile]);
  mockProvider(t, () => assert.fail("The download never calls the model"), null, read);
  const request = () => new Request("http://localhost/es/curriculum");
  const first = await getResumeDownload(request(), { params: Promise.resolve({ locale: "es" }) });
  assert.equal(first.status, 307);
  assert.equal(new URL(first.headers.get("location")).pathname, "/files/fixture/test/aa11.pdf");
  assert.equal(new URL(first.headers.get("location")).searchParams.get("dl"), "Ulises Sánchez - CV.pdf");
  const cited = () => getCitedResume(request(), { params: Promise.resolve({ locale: "es", assetId: file._id }) });
  assert.equal((await cited()).headers.get("location"), first.headers.get("location"));
  profile.resumeURL.asset._ref = nextFile._id;
  const second = await getResumeDownload(request(), { params: Promise.resolve({ locale: "es" }) });
  assert.equal(new URL(second.headers.get("location")).pathname, "/files/fixture/test/bb22.pdf");
  const withdrawn = await cited();
  assert.equal(withdrawn.status, 410);
  assert.equal(withdrawn.headers.get("location"), null);
  assert.match(await withdrawn.text(), /versión del currículum citada.*ya no está publicada/);
  process.env.ENGLISH_ENABLED = "true";
  assert.equal((await getResumeDownload(request(), { params: Promise.resolve({ locale: "en" }) })).status, 404);
});

test("a supported non-PDF attachment can be downloaded without becoming citation evidence", async (t) => {
  const { profile } = resumeFixture("", "");
  const file = { _id: "file-aa11-docx", _type: "sanity.fileAsset", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    url: "https://cdn.sanity.io/files/fixture/test/aa11.docx" };
  profile.resumeURL.asset._ref = file._id;
  mockProvider(t, () => assert.fail("The download does not call the model"), null, queryFixture([profile, file]));
  const request = new Request("http://localhost/es/curriculum");
  const response = await getResumeDownload(request, { params: Promise.resolve({ locale: "es" }) });
  assert.equal(response.status, 307);
  assert.equal(new URL(response.headers.get("location")).searchParams.get("dl"), "Ulises Sánchez - CV.docx");
});

test("the download distinguishes missing résumés from CMS failures and deadlines", async (t) => {
  let mode = "missing";
  const timeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, "timeout", (ms) => timeout(ms === 3000 ? 20 : ms));
  t.mock.method(globalThis, "fetch", async (input, init) => {
    if (mode === "missing") return Response.json({ result: null });
    if (mode === "failure") return Response.json({ error: { message: "CMS failure" } }, { status: 400 });
    const { signal } = new Request(input, init);
    return new Promise((_, reject) => {
      if (signal.aborted) reject(signal.reason);
      else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  for (const [next, status] of [["missing", 404], ["failure", 503], ["timeout", 504]]) {
    mode = next;
    const response = await getResumeDownload(new Request("http://localhost/es/curriculum"), { params: Promise.resolve({ locale: "es" }) });
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
});

test("a failed content read is distinct from an unpublished article", async (t) => {
  const result = replyWithTool(t, "construction", "No pude consultar el artículo.", () => Response.json({}, { status: 400 }));
  const response = await streamAgentChat(chatRequest(undefined, { text: "¿Cómo te construyeron?" }));
  const stream = await response.text();
  assert.match(stream, /No pude consultar la fuente/);
  assert.doesNotMatch(stream, /source-url|Todavía no hay/);
  assert.equal(result.length, 0);
});

test("construction finds the post and its slug in the active language", async (t) => {
  process.env.ENGLISH_ENABLED = "true";
  const result = replyWithTool(t, "construction", "Bug uses sprites.", queryFixture([
    { _id: "bug-post", _type: "article", language: "es", readyToPublish: true, name: "Cómo hice a Bug, la mascota", slug: { current: "bug-es" } },
    { _id: "bug-post-en", _type: "article", language: "en", readyToPublish: true, name: "Making Bug", shortDescription: "I built Bug, the site mascot, with sprites.", slug: { current: "making-bug" } },
  ]));

  const response = await streamAgentChat(chatRequest(undefined, { locale: "en", text: "How were you built?" }));
  assert.match(await response.text(), /"url":"\/en\/blog\/making-bug"/);
  assert.equal(result[0].article.summary, "I built Bug, the site mascot, with sprites.");
});

test("canceling the chat aborts an in-flight Sanity read", { timeout: 5000 }, async (t) => {
  const controller = new AbortController();
  const readStarted = Promise.withResolvers();
  const readAborted = Promise.withResolvers();
  replyWithTool(t, "projects", "Projects.", (request) => new Promise((_, reject) => {
    request.signal.addEventListener("abort", () => {
      readAborted.resolve();
      reject(request.signal.reason);
    }, { once: true });
    readStarted.resolve();
  }));

  const response = await streamAgentChat(chatRequest(controller.signal));
  const stream = response.text();
  try {
    await readStarted.promise;
    controller.abort();
    await readAborted.promise;
    assert.match(await stream, /"type":"abort"/);
  } finally {
    controller.abort();
  }
});

test("the live route rejects an English request while the locale is disabled", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected network request"));
  const response = await streamAgentChat(chatRequest(undefined, { locale: "en", text: "How were you built?" }));
  assert.equal(response.status, 400);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("chat history keeps sources and recommendation reasons and still accepts text-only snapshots", async (t) => {
  const storage = new Map([[storageKey, JSON.stringify({
    id: "stored",
    messages: [{ id: "first", role: "assistant", text: "Hola" }],
  })]]);
  globalThis.window = { localStorage: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } };
  t.after(() => { delete globalThis.window; });
  const original = readStoredChat();
  assert.deepEqual(original.messages[0].parts, [{ type: "text", text: "Hola" }]);
  const source = { type: "source-url", sourceId: "/es/contact", url: "/es/contact", title: "Contacto" };
  const offsite = { ...source, url: "//example.org/contact" };
  const recommendation = {
    type: "data-recommendation",
    id: "/es/blog/guia-next",
    data: { kind: "article", title: nextPost.name, url: "/es/blog/guia-next", reason: nextPost.shortDescription },
  };
  const wrongType = { ...recommendation, data: { ...recommendation.data, kind: "project" } };
  await storeChat(original.id, [...original.messages, {
    id: "second",
    role: "assistant",
    parts: [{ type: "text", text: "Escríbele desde Contacto." }, source, offsite, recommendation, wrongType],
  }]);
  assert.deepEqual(readStoredChat().messages.at(-1).parts, [{ type: "text", text: "Escríbele desde Contacto." }, source, recommendation]);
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

test("the chat treats only a nonempty reply finished with stop as complete", async () => {
  const partialText = "Respuesta parcial";
  for (const [finishReason, text, issue] of [
    ["stop", "Respuesta completa", null],
    ["stop", "", "incomplete"],
    ["content-filter", partialText, "filtered"],
    ["length", partialText, "incomplete"],
    ["tool-calls", partialText, "incomplete"],
    ["other", partialText, "incomplete"],
    ["error", partialText, "incomplete"],
  ]) {
    let result;
    const chunks = [
      { type: "start" },
      { type: "text-start", id: "a" },
      { type: "text-delta", id: "a", delta: text },
      { type: "text-end", id: "a" },
      { type: "finish", finishReason },
    ];
    const chat = new Chat({
      transport: new DefaultChatTransport({
        api: chatUrl,
        fetch: async () => modelReply(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")),
      }),
      onFinish(event) { result = event; },
    });
    await chat.sendMessage({ text: "Hola" });

    assert.equal(result.isError, false);
    assert.equal(result.finishReason, finishReason);
    assert.equal(getChatReplyIssue(result.message, result.finishReason), issue);
  }
});

test("Cloudflare rate limiting is reported to the client as a safe stream error", async (t) => {
  const outcomeLog = t.mock.method(console, "error", () => {});
  mockProvider(t, () => Response.json({ error: { message: "Private upstream details" } }, { status: 429 }));
  const response = await streamAgentChat(chatRequest());
  const stream = await response.text();

  assert.equal(response.status, 200);
  assert.ok(stream.includes(`"errorText":"${CHAT_RATE_LIMITED}"`));
  assert.doesNotMatch(stream, /Private upstream details/);
  const log = outcomeLog.mock.calls[0].arguments[0];
  assert.match(log, /"outcome":"rate_limited"/);
  assert.doesNotMatch(log, /Private upstream details/);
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
  const outcomeLog = t.mock.method(console, "info", () => {});
  const abortController = new AbortController();
  const upstreamAborted = Promise.withResolvers();
  mockProvider(t, (request) => pendingModelReply(request, upstreamAborted.resolve));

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
    while (!(await reader.read()).done) {}
    const outcome = JSON.parse(outcomeLog.mock.calls[0].arguments[0].slice("[Bug chat] ".length));
    assert.equal(outcome.outcome, "client_abort");
    assert.equal(outcome.requestId, response.headers.get("x-bug-request-id"));
  } finally {
    abortController.abort();
    await reader.cancel();
  }
});

test("logs an expired model deadline separately from a client abort", { timeout: 5000 }, async (t) => {
  const timeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, "timeout", (delay) => timeout(delay === 30_000 ? 40 : delay));
  const outcomeLog = t.mock.method(console, "warn", () => {});
  mockProvider(t, (request) => pendingModelReply(request));

  const response = await streamAgentChat(chatRequest());
  assert.match(await response.text(), /"type":"abort"/);
  const outcome = JSON.parse(outcomeLog.mock.calls[0].arguments[0].slice("[Bug chat] ".length));
  assert.equal(outcome.outcome, "timeout");
  assert.equal(outcome.requestId, response.headers.get("x-bug-request-id"));
});

test("logs when the provider finishes without replying", async (t) => {
  const outcomeLog = t.mock.method(console, "warn", () => {});
  mockProvider(t, () => new Response(modelChunk({}, "stop") + "data: [DONE]\n\n", {
    headers: { "content-type": "text/event-stream" },
  }));

  const response = await streamAgentChat(chatRequest());
  const stream = await response.text();
  assert.doesNotMatch(stream, /"type":"text-delta"/);
  const outcome = JSON.parse(outcomeLog.mock.calls[0].arguments[0].slice("[Bug chat] ".length));
  assert.equal(outcome.outcome, "empty_reply");
  assert.equal(outcome.finishReason, "stop");
});
