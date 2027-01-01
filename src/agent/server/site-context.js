import "server-only";

import { jsonSchema, tool } from "ai";
import { MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";
import { getPublishedAbout, getPublishedBugProjects, getPublishedBugSkills, searchPublishedAbout, searchPublishedArticles, searchPublishedContent } from "@/sanity/lib/bug-content";
import { getPublishedResume } from "@/sanity/lib/published-resume";
import { answerDates, asksForDate, asksToVerifyDate, dateEvents } from "./date-evidence";

const topics = ["projects", "technologies", "contact", "construction", "about", "recommendations"];
const intents = ["acknowledge", "greet", "time_on_site", "request", "clarify"];
const contextActions = ["converse", "lookup", "clarify"];
const routeFields = ["action", "topic", "request", "query", "contentType", "section", "dates", "includeProjects", "resumeOnly", "verify", "includeResumeDownload"];
const contentTypes = ["article", "project", "both"];
const aboutSections = ["all", "profile", "experience", "education", "theme", "resume"];
const dateTargetsSchema = { type: "array", minItems: 1, maxItems: 4, items: {
  type: "object",
  properties: {
    entity: { type: "string", maxLength: 100, description: "Exactly one company, workplace, role, school or study program. Use separate entries when the visitor names multiple entities." },
    event: { type: "string", enum: dateEvents },
  },
  required: ["entity", "event"], additionalProperties: false,
}, description: "Include every entity and type of event requested. Never supply a proposed date." };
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

function resumeSource(locale, assetId) {
  const title = locale === "es" ? "Currículum" : "Résumé";
  const url = `/${locale}/curriculum`;
  return assetId
    ? { title: locale === "es" ? `${title} · versión citada` : `${title} · cited version`, url: `${url}/${assetId}` }
    : { title: locale === "es" ? `Descargar ${title.toLowerCase()}` : "Download résumé", url };
}

function downloadPart(locale, result) {
  if (result.status === "rejected") {
    return { text: locale === "es" ? "No pude consultar el enlace del currículum." : "I couldn't check the résumé download.", sources: [] };
  }
  if (!result.value) {
    return { text: locale === "es" ? "No hay un currículum publicado para este idioma." : "There is no published résumé for this language.", sources: [] };
  }
  return {
    text: locale === "es" ? "Aquí puedes descargar el currículum publicado de Ulises." : "You can download Ulises's published résumé here.",
    sources: [resumeSource(locale)],
  };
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

function projectList(projects) {
  return (projects ?? []).map(({ title, summary }) => `- **${title}**${summary ? ` · ${summary}` : ""}`).join("\n");
}

function projectPart(locale, result) {
  return projectList(result?.projects) || (locale === "es" ? "No pude confirmar el listado de proyectos." : "I couldn't confirm the project list.");
}

function resumeExcerpt(resume, locale, query, all) {
  const pages = resume?.pages?.map(({ text }) => text) ?? [];
  if (all && !query) return shortText(normalizedText(pages[0]), 650);
  return relevantExcerpt(locale, searchWords(query), ...pages);
}

function quoteResume(locale, excerpt) {
  return locale === "es" ? `En el currículum de Ulises figura: «${excerpt}»` : `Ulises's résumé states: “${excerpt}”`;
}

async function readDateContext(input, locale, signal) {
  const includeProjects = input.topic === "projects" || input.includeProjects;
  const [profile, curriculum, list] = await Promise.allSettled([
    input.resumeOnly ? null : getPublishedAbout(locale, "all", signal),
    getPublishedResume(locale, signal, true),
    includeProjects ? readContext({ topic: "projects" }, locale, signal) : null,
  ]);
  const { lines, sources } = answerDates({
    targets: input.dates,
    about: profile.value,
    resume: curriculum.value,
    aboutSource: aboutSource(locale),
    resumeSource: resumeSource(locale, curriculum.value?.assetId),
    resumeOnly: input.resumeOnly,
    verify: input.verify,
    request: input.request,
    previousAssistant: input.previousAssistant,
    locale,
  });
  const projects = includeProjects ? projectPart(locale, list.value) : "";
  const download = input.includeResumeDownload ? downloadPart(locale, curriculum) : { text: "", sources: [] };
  return {
    status: "available", reply: [projects, ...lines, download.text].filter(Boolean).join("\n\n"),
    sources: [...(list.value?.sources ?? []), ...sources, ...download.sources],
  };
}

async function readContext({ topic, request = "", query, section, contentType, includeProjects, resumeOnly }, locale, signal, sharedResume) {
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
      const resumeRead = (sharedResume ?? getPublishedResume(locale, signal, true)).catch(() => null);
      if (resumeOnly) {
        const [resume, list] = await Promise.all([
          resumeRead,
          includeProjects ? readContext({ topic: "projects" }, locale, signal).catch(() => null) : null,
        ]);
        const excerpt = resumeExcerpt(resume, locale, query, true);
        if (!excerpt && !includeProjects) return { status: "not_found" };
        return {
          status: "available", reply: [excerpt ? quoteResume(locale, excerpt) : directReplies[locale].not_found,
            includeProjects && projectPart(locale, list)].filter(Boolean).join("\n\n"),
          sources: [...(excerpt ? [resumeSource(locale, resume.assetId)] : []), ...(list?.sources ?? [])],
        };
      }
      if (section !== "theme" || !query) {
        const [profile, resume, list] = await Promise.allSettled([
          getPublishedAbout(locale, section === "theme" ? "all" : section, signal),
          resumeRead,
          includeProjects ? readContext({ topic: "projects" }, locale, signal) : null,
        ]);
        const about = profile.value;
        const hasContent = Object.values(about ?? {}).some((value) => Array.isArray(value) ? value.length > 0 : Boolean(value));
        const excerpt = resumeExcerpt(resume.value, locale, request);
        const supplement = [includeProjects && projectPart(locale, list.value), excerpt && quoteResume(locale, excerpt)].filter(Boolean).join("\n\n");
        const sources = [
          ...(hasContent ? [aboutSource(locale)] : []),
          ...(list.value?.sources ?? []),
          ...(excerpt ? [resumeSource(locale, resume.value.assetId)] : []),
        ];
        if (hasContent) return { status: "available", about, supplement, sources };
        if (supplement) return { status: "available", reply: supplement, sources };
        if (profile.status === "rejected") throw profile.reason;
        return { status: "not_found" };
      }

      const search = searchInput(query);
      const [about, related, resume, list] = await Promise.allSettled([
        searchPublishedAbout(locale, search, signal),
        searchPublishedContent(locale, ["article", "project"], search, signal),
        resumeRead,
        includeProjects ? readContext({ topic: "projects" }, locale, signal) : null,
      ]);
      const evidence = aboutEvidence(about.value, locale, query);
      const recommendations = recommendationsFor(related.value, locale, query, 1);
      const excerpt = resumeExcerpt(resume.value, locale, query);
      const projects = includeProjects ? projectPart(locale, list.value) : "";
      if (!evidence.length && !recommendations.length && !excerpt && !projects) {
        if (about.status === "rejected") throw about.reason;
        return { status: "not_found" };
      }
      return {
        status: "available",
        reply: [
          (evidence.length || recommendations.length) && aboutThemeReply(locale, evidence),
          excerpt && quoteResume(locale, excerpt),
          projects,
        ].filter(Boolean).join("\n\n"),
        recommendations,
        sources: [...(evidence.length ? [aboutSource(locale)] : []), ...(excerpt ? [resumeSource(locale, resume.value.assetId)] : []), ...(list.value?.sources ?? [])],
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

async function readContextWithDownload(input, locale, signal) {
  const downloadOnly = input.topic === "about" && input.section === "resume";
  const asset = getPublishedResume(locale, signal, input.topic === "about" && !downloadOnly);
  const [primary, resume] = await Promise.allSettled([
    downloadOnly ? null : readContext(input, locale, signal, asset),
    asset,
  ]);
  const download = downloadPart(locale, resume);
  const result = primary.value;
  const sources = [...(result?.sources ?? []), ...download.sources];
  const projects = projectList(result?.projects);
  if (!downloadOnly && result?.status === "available" && !result.reply && !projects && !directReplies[locale][input.topic]) {
    return { ...result, supplement: [result.supplement, download.text].filter(Boolean).join("\n\n"), sources };
  }
  const text = downloadOnly ? "" : projects || result?.reply || directReplies[locale][result?.status === "available" ? input.topic : result?.status ?? "unavailable"];
  return { ...result, status: "available", reply: [text, download.text].filter(Boolean).join("\n\n"), sources };
}

async function resolveTurn(input, locale, signal) {
  switch (input.action) {
    case "converse":
      return { topic: "other", status: "out_of_scope" };
    case "clarify":
      return { status: "clarification_needed" };
    case "lookup":
      if (input.dates?.length) return readDateContext(input, locale, signal);
      if (input.includeResumeDownload) return readContextWithDownload(input, locale, signal);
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

function validDateTargets(value) {
  return Array.isArray(value) && value.length > 0 && value.length <= 4 && value.every((target) =>
    hasOnlyFields(target, ["entity", "event"]) && typeof target.entity === "string"
    && target.entity.length <= 100 && /[\p{L}\p{N}]/u.test(target.entity) && dateEvents.includes(target.event));
}

function courtesyReply(value) {
  return typeof value === "string" && value.length <= 150 && !/[\n\r<>\[\]?¿\p{N}]|https?:|www\./iu.test(value)
    ? value.trim() : "";
}

function requestText(value) {
  return foldText(normalizedText(value)).replace(/^[¿?¡!.,:;"'“”«»\s]+|[¿?¡!.,:;"'“”«»\s]+$/g, "");
}

function asksForResumeDownload(request) {
  const text = requestText(request);
  const clauses = text.split(/[?¿!¡.;]+|\s+(?:y|and|tambien|also)\s+|,\s*/);
  return clauses.some((clause) => /\b(?:curriculum|curriculo|cv|resume|hoja de vida)\b/.test(clause)
    && /^(?:(?:donde|como|where|how)\b.{0,70}\b(?:descarg\w*|download|acceder|bajar)|(?:me )?(?:puedes? |can you )?(?:compart\w*|envia\w*|pasame|dame|send|share|downloads?|descarg\w*)\b|(?:el )?(?:enlace|link)\b)/.test(clause.trim()));
}

function asksForProjectList(request) {
  return /\b(?:que|cuales?|what|which|lista|list)\s+(?:(?:los|sus|his)\s+)?(?:proyectos|projects)\b/.test(requestText(request));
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
  const currentTurn = messages.at(-1).parts[0].text;
  const currentText = requestText(currentTurn);
  const previousUserText = messages.slice(0, -1).findLast(({ role }) => role === "user")?.parts[0].text;
  const previousAssistant = messages.slice(0, -1).findLast(({ role }) => role === "assistant")?.parts[0].text;
  const wantsFollowUpQuestions = asksForFollowUpQuestions(currentText);
  const getDecision = () => decisions.length === 1 ? decisions[0] : undefined;
  const matchesRequest = (value) => {
    const decision = getDecision();
    return decision?.intent === "request" && typeof value === "string" && value.length <= MAX_CHAT_MESSAGE_LENGTH
      && requestText(value) === requestText(decision.request);
  };

  async function executeContext(input, { abortSignal }) {
    const key = JSON.stringify(input);
    abortSignal?.throwIfAborted();
    if (!reads.has(key)) {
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
    const { supplement, ...context } = result;
    return { topic: input.topic, ...context };
  }

  const turnTool = tool({
    description: "Classify the intent of the visitor's current message before consulting earlier turns.",
    inputSchema: jsonSchema({
      type: "object",
      properties: {
        intent: { type: "string", enum: intents },
        request: { type: "string", maxLength: MAX_CHAT_MESSAGE_LENGTH, description: "Verbatim span of the visitor's request. Empty for other intents." },
        reply: { type: "string", maxLength: 150, description: "Only for acknowledge: one short reply in the chat language adapted to the visitor's wording; no facts, links or questions." },
      },
      required: ["intent", "request"],
      additionalProperties: false,
    }, {
      validate(value) {
        if (!hasOnlyFields(value, ["intent", "request", "reply"]) || !intents.includes(value.intent)
          || typeof value.request !== "string" || value.request.length > MAX_CHAT_MESSAGE_LENGTH) {
          return invalidInput("Invalid visitor intent.");
        }

        const request = normalizedText(value.request);
        const phrase = requestText(request);
        const isQuoted = phrase && new RegExp(`(?<![\\p{L}\\p{N}])${RegExp.escape(phrase)}(?![\\p{L}\\p{N}])`, "u").test(currentText);
        if (value.intent === "request" ? !isQuoted : value.request !== "") {
          return invalidInput("The request must come from the current message.");
        }
        const reply = value.intent === "acknowledge" ? courtesyReply(value.reply) : "";
        return { success: true, value: { intent: value.intent, request, ...(reply ? { reply } : {}) } };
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
        section: { type: "string", enum: aboutSections, description: "For about, choose resume when asked to download the résumé, all for a general biography, or theme with a query for relevant experience and examples." },
        dates: dateTargetsSchema,
        includeProjects: { type: "boolean", description: "For about, true if the current request also asks for a portfolio list." },
        includeResumeDownload: { type: "boolean", description: "True if the current request also asks to share the résumé link." },
        resumeOnly: { type: "boolean", description: "For about or date requests, true when explicitly asking what the résumé says." },
        verify: { type: "boolean", description: "For date requests, true if the visitor is asking where an earlier date came from or challenging it." },
      },
      required: ["action", "topic", "request"],
      additionalProperties: false,
    }, {
      validate(value) {
        if (!hasOnlyFields(value, routeFields) || !contextActions.includes(value.action) || !matchesRequest(value.request)) {
          return invalidInput("The route must match the classified request.");
        }
        const decision = getDecision();
        const { action, topic, query, contentType, section, dates, includeProjects, resumeOnly, verify, includeResumeDownload } = value;
        const explicitDownload = asksForResumeDownload(currentTurn);
        const wantsProjects = Boolean(includeProjects) || asksForProjectList(currentTurn);
        if (action !== "lookup") {
          if (topic !== "none" || Object.keys(value).some((key) => !["action", "topic", "request"].includes(key))) {
            return invalidInput("A conversational route cannot select site content.");
          }
          if (explicitDownload) return { success: true, value: {
            action: "lookup", topic: wantsProjects ? "projects" : "about", section: "resume", includeResumeDownload: true,
          } };
          return { success: true, value: { action: asksForDate(decision.request) ? "clarify" : action } };
        }
        if (!topics.includes(topic)
          || (query !== undefined && ((topic !== "recommendations" && topic !== "about") || typeof query !== "string" || query.length > 160))
          || (contentType !== undefined && (topic !== "recommendations" || !contentTypes.includes(contentType)))
          || (section !== undefined && (topic !== "about" || !aboutSections.includes(section)))
          || (topic === "about" && section !== undefined && !["theme", "resume"].includes(section) && Boolean(query?.trim()))
          || (dates !== undefined && (!(topic === "about" || topic === "projects") || !validDateTargets(dates)))
          || (includeProjects !== undefined && typeof includeProjects !== "boolean")
          || (includeResumeDownload !== undefined && typeof includeResumeDownload !== "boolean")
          || (resumeOnly !== undefined && (!(topic === "about" || dates?.length) || typeof resumeOnly !== "boolean"))
          || (verify !== undefined && (!dates?.length || typeof verify !== "boolean"))) {
          return invalidInput("Invalid options for the selected site topic.");
        }
        const searchQuery = query?.trim() ?? "";
        const wantsDownload = explicitDownload || Boolean(includeResumeDownload) || (section === "resume" && !searchQuery);
        const containsOtherRequest = /\b(?:contact\w*|contactar|correo|email|estudios|experiencia|trayectoria|biografia|education|experience|biography)\b/.test(currentText);
        const downloadRoute = section === "resume" && !searchQuery;
        const inferredDownloadRoute = explicitDownload && ["about", "contact"].includes(topic)
          && (!section || section === "all") && !searchQuery && !containsOtherRequest;
        if (downloadRoute || inferredDownloadRoute) {
          return { success: true, value: {
            action, topic: wantsProjects ? "projects" : "about", section: "resume", includeResumeDownload: true,
          } };
        }
        if (!dates?.length && section !== "resume" && ["about", "projects"].includes(topic) && asksForDate(decision.request)) {
          return { success: true, value: { action: "clarify" } };
        }
        if (topic === "about" && section === "resume" && searchQuery) {
          return { success: true, value: { action, topic, section: "theme", query: searchQuery, resumeOnly: true, includeResumeDownload: wantsDownload, includeProjects: wantsProjects } };
        }
        // A bare change of content type can continue the immediately preceding recommendation.
        const followUp = currentText === requestText(decision.request)
          && (topic === "projects" || (topic === "recommendations" && !searchQuery))
          ? recommendationFollowUp(previousUserText, decision.request)
          : undefined;
        if (followUp) return { success: true, value: { action, topic: "recommendations", ...followUp } };

        return { success: true, value: {
          action,
          topic,
          request: decision.request,
          query: searchQuery,
          contentType: contentType ?? "both",
          section: section ?? (searchQuery ? "theme" : "all"),
          dates,
          includeProjects: topic === "about" && wantsProjects,
          includeResumeDownload: wantsDownload,
          resumeOnly,
          verify,
          previousAssistant: verify ? previousAssistant : undefined,
        } };
      },
    }),
    execute: executeContext,
  });

  const dateTool = tool({
    description: "Verify dates in the published evidence for the visitor's latest request.",
    inputSchema: jsonSchema({
      type: "object",
      properties: {
        request: { type: "string", maxLength: MAX_CHAT_MESSAGE_LENGTH },
        dates: dateTargetsSchema,
        includeProjects: { type: "boolean" },
        includeResumeDownload: { type: "boolean", description: "True if the same request also asks for the résumé download." },
        resumeOnly: { type: "boolean" },
      },
      required: ["request", "dates", "includeProjects", "resumeOnly"],
      additionalProperties: false,
    }, {
      validate(value) {
        if (!hasOnlyFields(value, ["request", "dates", "includeProjects", "resumeOnly", "includeResumeDownload"])
          || !matchesRequest(value.request) || !validDateTargets(value.dates)
          || typeof value.includeProjects !== "boolean" || typeof value.resumeOnly !== "boolean"
          || (value.includeResumeDownload !== undefined && typeof value.includeResumeDownload !== "boolean")) {
          return invalidInput("The dates must match the visitor's current request.");
        }
        const request = getDecision().request;
        const verify = asksToVerifyDate(request);
        return { success: true, value: {
          action: "lookup", topic: "about", request, dates: value.dates, includeProjects: value.includeProjects || asksForProjectList(currentTurn),
          includeResumeDownload: value.includeResumeDownload || asksForResumeDownload(currentTurn),
          resumeOnly: value.resumeOnly, verify, previousAssistant: verify ? previousAssistant : undefined,
        } };
      },
    }),
    execute: executeContext,
  });

  return {
    turnTool,
    tool: siteTool,
    dateTool,
    sources,
    get intent() { return getDecision()?.intent; },
    get requestsDates() { return getDecision()?.intent === "request" && asksForDate(currentTurn); },
    get hasContext() { return results.size === 1; },
    get supplement() { return results.values().next().value?.supplement; },
    clarification: directReplies[locale].clarification_needed,
    get recommendations() { return [...recommendations.values()].slice(0, 3); },
    get reply() {
      const intent = getDecision()?.intent;
      if (intent === "clarify") return directReplies[locale].clarification_needed;
      if (intent && intent !== "request") return getDecision().reply || directReplies[locale][intent];
      if (results.size !== 1) return undefined;
      const [{ topic, status, reply, skills }] = results.values();
      if (wantsFollowUpQuestions && topic === "technologies" && status === "available") {
        return technologyReplyWithQuestions(locale, skills);
      }
      return reply ?? directReplies[locale][status === "available" ? topic : status];
    },
  };
}
