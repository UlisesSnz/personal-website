import "server-only";

import { jsonSchema, tool } from "ai";
import { MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";
import { getPublishedAbout, getPublishedBugProjects, getPublishedBugSkills, searchPublishedAbout, searchPublishedArticles, searchPublishedContent } from "@/sanity/lib/bug-content";

const topics = ["projects", "technologies", "contact", "construction", "about", "recommendations"];
const intents = ["acknowledge", "greet", "time_on_site", "request", "clarify"];
const contextActions = ["converse", "lookup", "clarify"];
const routeFields = ["action", "topic", "request", "query", "contentType", "section"];
const contentTypes = ["article", "project", "both"];
const aboutSections = ["all", "profile", "experience", "education", "theme"];
const readTimeout = 3000;
const stopWords = new Set("the and with for from about using what how does has have can could that this into some any me you on of in to or my it work building something sobre para con los las el la un una unos unas del por que como este esta esos esas quien tiene tengo utiliza uses use quiero puedo puedes algunos algunas algo recomendar recomienda recomiendas recommend suggest recomiendame recomendame sugiereme proyectos proyecto projects project posts post articulo articulos articles article desarrollo contenido content blog guias guia guide guides en al su mi nos".split(" "));
const sentences = {
  es: new Intl.Segmenter("es", { granularity: "sentence" }),
  en: new Intl.Segmenter("en", { granularity: "sentence" }),
};

const constructionSearch = {
  es: {
    intent: "Cómo Ulises Sánchez creó e implementó a Bug, la mascota virtual (canario y asistente de IA) de su sitio personal",
    entity: "bug",
    category: "mascot*",
    role: "asistent*",
    alias: "canar*",
  },
  en: {
    intent: "How Ulises Sánchez designed and built Bug, the virtual canary mascot and AI assistant on his personal portfolio site",
    entity: "bug",
    category: "mascot*",
    role: "assist*",
    alias: "canar*",
  },
};

const directReplies = {
  es: {
    acknowledge: "¡De acuerdo! Aquí estoy si necesitas algo más.",
    greet: "¡Hola! Soy Bug. ¿Qué te gustaría saber sobre Ulises o el sitio?",
    time_on_site: "No tengo una fecha confirmada de cuándo llegué al sitio.",
    clarification_needed: "¿Qué te gustaría saber sobre el sitio?",
    contact: "Puedes escribirle a Ulises desde la página de Contacto. Ahí encontrarás su correo público y un formulario.",
    article_pending: "Todavía no hay un artículo publicado en español sobre cómo me construyeron.",
    unavailable: "No pude consultar la fuente en este momento. Inténtalo de nuevo en un momento.",
    not_found: "La fuente publicada no tiene suficiente información para responder esa pregunta.",
    topic_needed: "¿Sobre qué tema te gustaría ver posts o proyectos?",
    no_recommendations: "No encontré una recomendación clara para ese tema en el contenido publicado.",
    recommendations: "Estas recomendaciones pueden ayudarte a explorar ese tema.",
  },
  en: {
    acknowledge: "Got it! I'm here if you need anything else.",
    greet: "Hi! I'm Bug. What would you like to know about Ulises or the site?",
    time_on_site: "I don't have a confirmed date for when I joined the site.",
    clarification_needed: "What would you like to know about the site?",
    contact: "You can reach Ulises through the Contact page, where you'll find his public email and a contact form.",
    article_pending: "There isn't a published article in English about how I was built yet.",
    unavailable: "I couldn't check the source right now. Please try again in a moment.",
    not_found: "The published source doesn't have enough information to answer that question.",
    topic_needed: "What topic would you like to explore through posts or projects?",
    no_recommendations: "I couldn't find a clear recommendation for that topic in the published content.",
    recommendations: "These recommendations can help you explore that topic.",
  },
};

function shortText(value, limit) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function foldText(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function searchWords(text) {
  const words = foldText(text).match(/[\p{L}\p{N}][\p{L}\p{N}.+#-]*/gu) ?? [];
  return [...new Set(words.map((word) => word.replace(/[.-]+$/, ""))
    .filter((word) => word.length > 1 && !stopWords.has(word)))];
}

function searchInput(intent) {
  const [entity = "", category = "", role = "", alias = ""] = searchWords(intent);
  return { intent, entity, category, role, alias };
}

function asksForFollowUpQuestions(value) {
  const asksWhatToAsk = /\b(?:que(?: mas| otras cosas)? (?:puedo|podria|deberia) preguntar(?:te)?|what(?: else| (?:other )?questions)? (?:can|could|should) i ask)\b/;
  const asksForQuestions = /\b(?:recomiend\w*|recomendar\w*|sugier\w*|recommend\w*|suggest\w*) (?:(?:algunas|otras|un par de|a few|some|other) )?(?:preguntas|questions)\b/;
  return asksWhatToAsk.test(value) || asksForQuestions.test(value);
}

function contentSource(locale, section, document) {
  const slug = document?.slug;
  const title = shortText(document?.name, 160);
  if (!title || typeof slug !== "string" || !slug || slug === "." || slug === ".." || /[/\\]/.test(slug)) return null;

  return { title, url: `/${locale}/${section}/${encodeURIComponent(slug)}` };
}

function isAboutBuildingBug({ name, shortDescription, body }) {
  const text = [name, shortDescription, body].join(" ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const refersToSiteAssistant = /\b(?:bug|mi (?:sitio|web|blog|portafolio)|my (?:personal )?(?:site|website|blog|portfolio))\b/.test(text)
    && /\b(?:mascota|mascot|virtual pet|canario|canary|asistente|assistant|chatbot)\b/.test(text);
  return refersToSiteAssistant
    && /\b(?:hice|made|built|build\w*|crea\w*|cree|creat\w*|constru\w*|implement\w*|desarroll\w*|develop\w*|integr\w*|arquitectura|architecture)\b/.test(text);
}

function aboutSource(locale) {
  return { title: locale === "es" ? "Sobre mí" : "About", url: `/${locale}/about` };
}

function normalizedText(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

function matchedWords(words, text) {
  const keys = (word) => word.replace(/[.-]/g, "");
  const terms = new Set(searchWords(text).map(keys));
  return words.filter((word) => {
    const term = keys(word);
    return terms.has(term) || terms.has(`${term}s`) || (term.endsWith("s") && terms.has(term.slice(0, -1)));
  }).length;
}

function relevantExcerpt(locale, words, ...fields) {
  let best = "";
  let strongest = 0;
  for (const field of fields) {
    const text = normalizedText(field).slice(0, 15_000);
    for (const { segment } of sentences[locale].segment(text)) {
      const sentence = segment.trim();
      if (sentence.length < 15 || sentence.length > 260) continue;
      const matches = matchedWords(words, sentence);
      if (matches <= strongest) continue;
      strongest = matches;
      best = sentence;
    }
  }
  return best;
}

function recommendationsFor(documents, locale, query, limit) {
  const words = searchWords(query);
  const recommendations = new Map();
  for (const document of documents ?? []) {
    const kind = document._type;
    if (kind !== "article" && kind !== "project") continue;
    const source = contentSource(locale, kind === "article" ? "blog" : "projects", document);
    if (!source || recommendations.has(source.url)) continue;

    const reason = relevantExcerpt(locale, words, document.shortDescription, document.body)
      || (matchedWords(words, source.title) ? shortText(normalizedText(document.shortDescription), 260) : "");
    if (!reason) continue;
    recommendations.set(source.url, { ...source, kind, reason });
    if (recommendations.size === limit) break;
  }
  return [...recommendations.values()];
}

function aboutEvidence(documents, locale, query) {
  const words = searchWords(query);
  return (documents ?? []).flatMap((document) => {
    const excerpt = relevantExcerpt(locale, words, document.biography, document.description);
    const skills = (document.skillSections ?? []).flatMap((section) => section?.skills ?? [])
      .filter((skill) => typeof skill === "string" && matchedWords(words, skill));
    const title = shortText([document.jobTitle, document.name, document.studyCenter].filter(Boolean).join(" · "), 160);
    return excerpt || skills.length || matchedWords(words, title) ? [{ title, excerpt, skills }] : [];
  }).slice(0, 2);
}

function aboutThemeReply(locale, evidence) {
  if (!evidence.length) {
    return locale === "es"
      ? "Encontré un ejemplo en el portafolio relacionado con tu pregunta."
      : "I found an example in the portfolio related to your question.";
  }

  const skills = [...new Set(evidence.flatMap(({ skills }) => skills))];
  const lines = [];
  if (skills.length) {
    lines.push(locale === "es"
      ? `En Sobre mí, Ulises incluye ${skills.join(", ")} entre sus habilidades.`
      : `In About, Ulises lists ${skills.join(", ")} among his skills.`);
  }
  for (const { title, excerpt } of evidence) {
    if (excerpt) lines.push(title ? `${title}\n«${excerpt}»` : `«${excerpt}»`);
    else if (title) lines.push(title);
  }
  return lines.join("\n\n");
}

function technologyReplyWithQuestions(locale, skills) {
  const examples = skills.slice(0, 4)
    .map(({ title, items }) => `- ${normalizedText(title)}: ${items.slice(0, 4).map(normalizedText).join(", ")}`)
    .join("\n");
  return locale === "es"
    ? `Ulises lista estas tecnologías y habilidades en su perfil:\n\n${examples}\n\nTambién puedes preguntarme:\n\n- ¿En qué proyectos ha usado estas tecnologías?\n- ¿Qué experiencia profesional tiene Ulises?`
    : `Ulises lists these technologies and skills in his profile:\n\n${examples}\n\nYou can also ask me:\n\n- Which projects has he used these technologies in?\n- What is Ulises's professional experience?`;
}

async function readContext({ topic, query, section, contentType }, locale, signal) {
  switch (topic) {
    case "projects": {
      const documents = await getPublishedBugProjects(locale, signal);
      const projects = (documents ?? []).flatMap((document) => {
        const source = contentSource(locale, "projects", document);
        return source ? [{ ...source, summary: shortText(document.shortDescription, 500) }] : [];
      });
      return projects.length
        ? { status: "available", projects, sources: projects.map(({ title, url }) => ({ title, url })) }
        : { status: "not_found" };
    }
    case "technologies": {
      const sections = await getPublishedBugSkills(locale, signal);
      const skills = (sections ?? []).slice(0, 12).flatMap((section) => {
        const title = shortText(section?.title, 100);
        const items = (section?.skills ?? []).map((value) => shortText(value, 80)).filter(Boolean).slice(0, 20);
        return title && items.length ? [{ title, items }] : [];
      });
      return skills.length
        ? { status: "available", skills, sources: [aboutSource(locale)] }
        : { status: "not_found" };
    }
    case "contact":
      return {
        status: "available",
        options: ["public email", "contact form"],
        sources: [{ title: locale === "es" ? "Contacto" : "Contact", url: `/${locale}/contact` }],
      };
    case "construction": {
      const candidates = await searchPublishedArticles(locale, constructionSearch[locale], signal);
      const article = (candidates ?? []).find(isAboutBuildingBug);
      if (!article) return { status: "article_pending" };

      const source = contentSource(locale, "blog", article);
      const summary = shortText(article.shortDescription, 500);
      const body = shortText(article.body, 7500);
      return source && (summary || body)
        ? { status: "available", article: { title: source.title, summary, body }, sources: [source] }
        : { status: "not_found" };
    }
    case "about": {
      if (section !== "theme" || !query) {
        const about = await getPublishedAbout(locale, section === "theme" ? "all" : section, signal);
        const hasContent = Object.values(about ?? {}).some((value) => Array.isArray(value) ? value.length > 0 : Boolean(value));
        return hasContent ? { status: "available", about, sources: [aboutSource(locale)] } : { status: "not_found" };
      }

      const search = searchInput(query);
      const [about, related] = await Promise.all([
        searchPublishedAbout(locale, search, signal),
        searchPublishedContent(locale, ["article", "project"], search, signal).catch(() => []),
      ]);
      const evidence = aboutEvidence(about, locale, query);
      const recommendations = recommendationsFor(related, locale, query, 1);
      if (!evidence.length && !recommendations.length) return { status: "not_found" };
      return {
        status: "available",
        reply: aboutThemeReply(locale, evidence),
        recommendations,
        sources: evidence.length ? [aboutSource(locale)] : [],
      };
    }
    case "recommendations": {
      if (!query) return { status: "topic_needed" };
      const types = contentType === "both" ? ["article", "project"] : [contentType];
      const documents = await searchPublishedContent(locale, types, searchInput(query), signal);
      const recommendations = recommendationsFor(documents, locale, query, 3);
      return recommendations.length ? { status: "available", recommendations } : { status: "no_recommendations" };
    }
  }
}

async function resolveTurn(input, locale, signal) {
  switch (input.action) {
    case "converse":
      return { topic: "other", status: "out_of_scope" };
    case "clarify":
      return { status: "clarification_needed" };
    case "lookup":
      return readContext(input, locale, signal);
  }
}

function hasOnlyFields(value, fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every((key) => fields.includes(key));
}

function invalidInput(message) {
  return { success: false, error: new Error(message) };
}

function requestText(value) {
  return foldText(normalizedText(value)).replace(/^[¿?¡!.,:;"'“”«»\s]+|[¿?¡!.,:;"'“”«»\s]+$/g, "");
}

function recommendationFollowUp(previousMessage, request) {
  const type = requestText(request).match(/^(?:y|and|what about)\s+(?:(?:los|las|the)\s+)?(proyectos?|projects?|posts?|articulos?|articles?)$/)?.[1];
  const previous = requestText(previousMessage);
  if (!type || !/^(?:recomiend\w*|sugier\w*|recommend|suggest)\b/.test(previous) || asksForFollowUpQuestions(previous)) return undefined;

  return {
    query: searchWords(previousMessage).slice(0, 12).join(" "),
    contentType: type.startsWith("pro") ? "project" : "article",
  };
}

export function createSiteContext(locale, messages) {
  const sources = new Map();
  const recommendations = new Map();
  const reads = new Map();
  const results = new Map();
  const decisions = [];
  const currentText = requestText(messages.at(-1).parts[0].text);
  const previousUserText = messages.slice(0, -1).findLast(({ role }) => role === "user")?.parts[0].text;
  const wantsFollowUpQuestions = asksForFollowUpQuestions(currentText);
  const getDecision = () => decisions.length === 1 ? decisions[0] : undefined;

  const turnTool = tool({
    description: "Classify the intent of the visitor's current message before consulting earlier turns.",
    inputSchema: jsonSchema({
      type: "object",
      properties: {
        intent: { type: "string", enum: intents },
        request: { type: "string", maxLength: MAX_CHAT_MESSAGE_LENGTH, description: "Verbatim span of the visitor's request. Empty for other intents." },
      },
      required: ["intent", "request"],
      additionalProperties: false,
    }, {
      validate(value) {
        if (!hasOnlyFields(value, ["intent", "request"]) || !intents.includes(value.intent)
          || typeof value.request !== "string" || value.request.length > MAX_CHAT_MESSAGE_LENGTH) {
          return invalidInput("Invalid visitor intent.");
        }

        const request = normalizedText(value.request);
        const phrase = requestText(request);
        const isQuoted = phrase && new RegExp(`(?<![\\p{L}\\p{N}])${RegExp.escape(phrase)}(?![\\p{L}\\p{N}])`, "u").test(currentText);
        if (value.intent === "request" ? !isQuoted : value.request !== "") {
          return invalidInput("The request must come from the current message.");
        }
        return { success: true, value: { intent: value.intent, request } };
      },
    }),
    execute(input) {
      decisions.push(input);
      return input;
    },
  });

  const siteTool = tool({
    description: "Resolve the request identified by classify_turn. Use earlier turns to resolve genuine references, including the topic of a recommendation when the visitor changes the type of content.",
    inputSchema: jsonSchema({
      type: "object",
      properties: {
        action: { type: "string", enum: contextActions },
        topic: { type: "string", enum: [...topics, "none"], description: "The site section for lookup. Use none for other actions." },
        request: { type: "string", maxLength: MAX_CHAT_MESSAGE_LENGTH, description: "Copy the request from the classify_turn result verbatim." },
        query: { type: "string", maxLength: 160, description: "Brief topical search phrase for recommendations or about/theme. Keep important names and useful synonyms, such as 'domótica Home Assistant' for home automation. Resolve follow-ups using the previous topic." },
        contentType: { type: "string", enum: contentTypes, description: "For recommendations, choose article, project, or both according to the visitor's request." },
        section: { type: "string", enum: aboutSections, description: "For about, choose a factual section, all for a general biography, or theme with a query for relevant experience and examples." },
      },
      required: ["action", "topic", "request"],
      additionalProperties: false,
    }, {
      validate(value) {
        const decision = getDecision();
        if (decision?.intent !== "request" || !hasOnlyFields(value, routeFields)
          || !contextActions.includes(value.action) || typeof value.request !== "string"
          || value.request.length > MAX_CHAT_MESSAGE_LENGTH
          || requestText(value.request) !== requestText(decision.request)) {
          return invalidInput("The route must match the classified request.");
        }
        const { action, topic, query, contentType, section } = value;
        if (action !== "lookup") {
          return topic === "none" && query === undefined && contentType === undefined && section === undefined
            ? { success: true, value: { action } }
            : invalidInput("A conversational route cannot select site content.");
        }
        if (!topics.includes(topic)
          || (query !== undefined && ((topic !== "recommendations" && topic !== "about") || typeof query !== "string" || query.length > 160))
          || (contentType !== undefined && (topic !== "recommendations" || !contentTypes.includes(contentType)))
          || (section !== undefined && (topic !== "about" || !aboutSections.includes(section)))
          || (topic === "about" && section !== undefined && section !== "theme" && Boolean(query?.trim()))) {
          return invalidInput("Invalid options for the selected site topic.");
        }
        const searchQuery = query?.trim() ?? "";
        // A bare change of content type can continue the immediately preceding recommendation.
        const followUp = currentText === requestText(decision.request)
          && (topic === "projects" || (topic === "recommendations" && !searchQuery))
          ? recommendationFollowUp(previousUserText, decision.request)
          : undefined;
        if (followUp) return { success: true, value: { action, topic: "recommendations", ...followUp } };

        return { success: true, value: {
          action,
          topic,
          query: searchQuery,
          contentType: contentType ?? "both",
          section: section ?? (searchQuery ? "theme" : "all"),
        } };
      },
    }),
    async execute(input, { abortSignal }) {
      const key = JSON.stringify(input);
      abortSignal?.throwIfAborted();
      if (!reads.has(key)) {
        // One context can provide both evidence and recommendations. Reuse it for identical tool calls.
        if (reads.size > 0) return { topic: input.topic, status: "context_already_selected" };
        const deadline = AbortSignal.timeout(readTimeout);
        const signal = abortSignal ? AbortSignal.any([abortSignal, deadline]) : deadline;
        reads.set(key, resolveTurn(input, locale, signal).catch(() => {
          abortSignal?.throwIfAborted();
          return { status: "unavailable" };
        }));
      }

      const result = await reads.get(key);
      abortSignal?.throwIfAborted();
      for (const source of result.sources ?? []) sources.set(source.url, source);
      for (const recommendation of result.recommendations ?? []) recommendations.set(recommendation.url, recommendation);
      results.set(key, { topic: input.topic, ...result });
      return { topic: input.topic, ...result };
    },
  });

  return {
    turnTool,
    tool: siteTool,
    sources,
    get intent() { return getDecision()?.intent; },
    get hasContext() { return results.size === 1; },
    clarification: directReplies[locale].clarification_needed,
    get recommendations() { return [...recommendations.values()].slice(0, 3); },
    get reply() {
      const intent = getDecision()?.intent;
      if (intent === "clarify") return directReplies[locale].clarification_needed;
      if (intent && intent !== "request") return directReplies[locale][intent];
      if (results.size !== 1) return undefined;
      const [{ topic, status, reply, skills }] = results.values();
      if (wantsFollowUpQuestions && topic === "technologies" && status === "available") {
        return technologyReplyWithQuestions(locale, skills);
      }
      return reply ?? directReplies[locale][status === "available" ? topic : status];
    },
  };
}
