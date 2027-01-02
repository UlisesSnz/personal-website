import "server-only";

import { jsonSchema, tool } from "ai";
import { MAX_CHAT_MESSAGE_LENGTH } from "@/agent/chat-messages";
import { getPublishedAbout, getPublishedBugProjects, getPublishedBugSkills, getPublishedProjectsByIdentifier, getPublishedSiteProjectCandidates, searchPublishedAbout, searchPublishedArticles, searchPublishedContent } from "@/sanity/lib/bug-content";
import { getPublishedResume } from "@/sanity/lib/published-resume";
import { answerDates, asksForDate, asksToVerifyDate, dateEvents } from "./date-evidence";

const topics = ["projects", "project_details", "technologies", "contact", "construction", "about", "recommendations"];
const intents = ["acknowledge", "greet", "time_on_site", "request", "clarify"];
const contextActions = ["converse", "lookup", "clarify"];
const routeFields = ["action", "topic", "request", "query", "contentType", "section", "dates", "includeProjects", "resumeOnly", "verify", "includeResumeDownload", "projectTargets", "projectFocus", "includeSkills"];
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
const projectTargetsSchema = { type: "array", minItems: 1, maxItems: 3, items: {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["site", "project"] },
    name: { type: "string", maxLength: 120, description: "Exact title or slug if the visitor supplied it, otherwise the project's name. Omit for kind site." },
  },
  required: ["kind"], additionalProperties: false,
}, description: "Only for project_details. Use kind site for this website or its blog, and one kind project entry per other named project." };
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
    greet: "¡Hola! Qué gusto leerte.",
    time_on_site: "No tengo una fecha confirmada de cuándo llegué al sitio.",
    clarification_needed: "¿Qué te gustaría saber sobre el sitio?",
    review_clarification_needed: "¿Qué afirmación quieres que revise?",
    ambiguous_project: "Encontré varias fichas que coinciden. ¿Cuál es el título completo o el enlace del proyecto que quieres consultar?",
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
    greet: "Hi! Good to hear from you.",
    time_on_site: "I don't have a confirmed date for when I joined the site.",
    clarification_needed: "What would you like to know about the site?",
    review_clarification_needed: "Which claim would you like me to check?",
    ambiguous_project: "I found several matching projects. What's the full title or link of the project you mean?",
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

function projectName(value) {
  return foldText(normalizedText(value)).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function mentionedProfileSkills(skills, request) {
  const text = foldText(normalizedText(request));
  return skills.filter((skill) => {
    const name = RegExp.escape(foldText(normalizedText(skill)));
    return new RegExp(`(?<![\\p{L}\\p{N}+#])${name}(?![\\p{L}\\p{N}+#]|\\.[\\p{L}\\p{N}])`, "u").test(text);
  });
}

function profileSkillListing(locale, skills) {
  return locale === "es"
    ? `En **Sobre mí**, Ulises lista ${skills.join(", ")} entre sus habilidades.`
    : `In **About**, Ulises lists ${skills.join(", ")} among his skills.`;
}

function findNamedProjects(documents, name) {
  const target = projectName(name);
  const exact = documents.filter((document) => [document.name, document.slug].some((value) => projectName(value) === target));
  if (exact.length) return exact;

  return documents.filter((document) => ` ${projectName(document.name)} `.includes(` ${target} `));
}

async function findProjectCandidates(target, locale, signal) {
  if (target.kind === "site") return getPublishedSiteProjectCandidates(locale, signal);

  const exact = await getPublishedProjectsByIdentifier(locale, target.name, signal);
  if (exact?.length) return exact;

  const documents = await searchPublishedContent(locale, ["project"], searchInput(target.name), signal);
  return findNamedProjects((documents ?? []).filter(({ _type }) => _type === "project"), target.name);
}

function projectChoiceScope(request, previousQuestion) {
  if (!asksAboutEarlierTechnicalChoice(request) || /\bversion(?:es|s)?\b/.test(requestText(request))) return [];
  const aspect = requestText(previousQuestion).match(/\b(?:que|what|which) ([\p{L}\p{N}.+#-]+(?: [\p{L}\p{N}.+#-]+){0,3}?) (?:usa[n]?|utiliza[n]?|construy\w*|hic\w*|did|does|do|is|was|were)\b/u)?.[1];
  return aspect ? searchWords(aspect) : [];
}

function scopeProjectEvidence({ summary, body, tables }, headings, scope) {
  if (!scope.length) return { summary, body, tables };

  const matchesScope = (text) => matchedWords(scope, text) === scope.length;
  const headingsByText = new Set((headings ?? []).map(normalizedText));
  let inMatchingSection = false;
  const paragraphs = body.split(/\r?\n\s*\r?\n/).filter((paragraph) => {
    const matches = matchesScope(paragraph);
    if (headingsByText.has(normalizedText(paragraph))) inMatchingSection = matches;
    return inMatchingSection || matches;
  });
  return {
    summary: matchesScope(summary) ? summary : "",
    body: paragraphs.join("\n\n"),
    tables: tables.map((rows) => rows.filter((row) => matchesScope(row.join(" ")))).filter((rows) => rows.length),
  };
}

function documentsRejectedAlternative({ summary, body, tables }) {
  const text = foldText([summary, body, tables.flat(2).join(" ")].join(" "));
  return /\b(?:descart\w*|rechaz\w*|rule[ds]? out|reject\w*|dropped)\b/.test(text);
}

async function readProjectEvidence(target, locale, signal, scope) {
  const candidates = await findProjectCandidates(target, locale, signal) ?? [];
  if (candidates.length > 1 && target.kind === "project") return { status: "ambiguous_project", target };
  const document = candidates.length === 1 ? candidates[0] : null;
  const source = contentSource(locale, "projects", document);
  const summary = shortText(document?.shortDescription, 500);
  const body = shortText(document?.body, 14_000);
  const tables = (document?.tables ?? []).filter(({ rows }) => rows?.length).map(({ rows }) => {
    return rows.map((row) => (row ?? []).slice(0, 6).map((cell) => shortText(cell, 180)));
  });
  if (!source || !(summary || body || tables.length)) return { status: "not_found", target };
  const evidence = scopeProjectEvidence({ summary, body, tables }, document?.headings, scope);
  return { status: "available", target, title: source.title, ...evidence, source };
}

async function readProjectDetails(input, locale, signal) {
  const targets = [...new Map(input.projectTargets.map((target) => [normalizedText(target.name).toLowerCase(), target])).values()];
  const scope = projectChoiceScope(input.request, input.previousQuestion);
  const [projects, profile] = await Promise.all([
    Promise.allSettled(targets.map((target) => readProjectEvidence(target, locale, signal, scope))),
    input.includeSkills
      ? readContext({ topic: "technologies" }, locale, signal).catch(() => ({ status: "unavailable" }))
      : null,
  ]);
  const evidence = projects.map((result, index) => result.value ?? { status: "unavailable", target: targets[index] });
  const statuses = [...evidence.map(({ status }) => status), profile?.status];
  const status = ["available", "ambiguous_project", "unavailable"].find((status) => statuses.includes(status)) ?? "not_found";
  const asksForRejection = /\b(?:descart\w*|rechaz\w*|rule[ds]? out|reject\w*)\b/.test(requestText(input.request));
  const unconfirmedRejection = scope.length && asksForRejection && !profile && evidence.length === 1
    && evidence[0].status === "available" && !documentsRejectedAlternative(evidence[0]);
  const skills = [...new Set(profile?.skills?.flatMap(({ items }) => items) ?? [])];
  const mentionedSkills = mentionedProfileSkills(skills, [input.request, input.previousAssistant].filter(Boolean).join(" "));
  const profileSkills = (mentionedSkills.length ? mentionedSkills : skills).slice(0, 8);
  const supplement = profileSkills.length ? profileSkillListing(locale, profileSkills) : profile
    ? (locale === "es" ? "No pude confirmar las habilidades publicadas en **Sobre mí**." : "I couldn't confirm the skills published in **About**.")
    : "";
  const previousQuestion = shortText(input.previousQuestion, 600);
  return {
    status,
    reply: unconfirmedRejection ? (locale === "es"
      ? `Los pasajes de la ficha sobre «${scope.join(" ")}» no especifican qué alternativa se descartó.`
      : `The project passages about “${scope.join(" ")}” do not specify which alternative was ruled out.`) : undefined,
    projectEvidence: evidence.map(({ source, ...project }) => project),
    conversationReference: {
      focus: input.projectFocus || undefined,
      previousQuestion: previousQuestion && previousQuestion !== input.projectFocus ? previousQuestion : undefined,
    },
    previousAnswerToReview: shortText(input.previousAssistant, 1600) || undefined,
    profileListedSeparately: Boolean(supplement),
    supplement,
    sources: [...evidence.flatMap(({ source }) => source ? [source] : []), ...(profile?.sources ?? [])],
  };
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

async function readContext(input, locale, signal, sharedResume) {
  const { topic, request = "", query, section, contentType, includeProjects, resumeOnly } = input;
  switch (topic) {
    case "project_details":
      return readProjectDetails(input, locale, signal);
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
      const verifiedSkills = input.verify ? [...new Set(mentionedProfileSkills(skills.flatMap(({ items }) => items), request))] : [];
      const verificationReply = verifiedSkills.length ? [
        profileSkillListing(locale, verifiedSkills),
        locale === "es" ? "El perfil presenta habilidades generales. Para confirmar su uso en un proyecto concreto, hace falta la documentación de ese proyecto."
          : "The profile describes general skills. Confirming their use in a particular project requires that project's documentation.",
      ].join(" ") : undefined;
      return skills.length
        ? { status: "available", skills, reply: verificationReply, ...(query ? { skillFocus: query } : {}), sources: [aboutSource(locale)] }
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
      return { status: input.verify ? "review_clarification_needed" : "clarification_needed" };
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

function validProjectTargets(value) {
  return Array.isArray(value) && value.length > 0 && value.length <= 3 && value.every((target) =>
    hasOnlyFields(target, ["kind", "name"]) && (target.kind === "site" ? target.name === undefined
      : target.kind === "project" && typeof target.name === "string" && target.name.length <= 120 && Boolean(projectName(target.name))));
}

function socialReply(value, intent) {
  if (!["acknowledge", "greet"].includes(intent) || typeof value !== "string" || value.length > 150
    || /[\n\r<>\[\]]|https?:|www\./iu.test(value)) return "";
  if (intent === "acknowledge" && /[?¿\p{N}]/u.test(value)) return "";
  if (intent === "greet" && /\b(?:18|19|20|21)\d{2}\b/u.test(value)) return "";
  return value.trim();
}

function requestText(value) {
  return foldText(normalizedText(value)).replace(/^[¿?¡!.,:;"'“”«»\s]+|[¿?¡!.,:;"'“”«»\s]+$/g, "");
}

function asksForSiteTechnology(request) {
  const text = requestText(request);
  const refersToSite = /\b(?:est[ea] (?:sitio|web|blog|portafolio|pagina web)|(?:this|your) (?:site|website|blog|portfolio))\b/;
  const asksAboutImplementation = /\b(?:stack|tecnolog\w*|frameworks?|cms|arquitectura|architecture|hosting|tecnic[oa]|technical|con que|built|made with|implement\w*|bases? de datos|databases?|usa[nr]?|utiliza[nr]?|uses?|runs? on)\b/;
  return refersToSite.test(text) && asksAboutImplementation.test(text);
}

function asksForProfileTechnology(request) {
  const text = requestText(request);
  const refersToUlises = /\b(?:ulises|el autor|the author|the owner)\b/;
  const refersToProfile = /\b(?:en general|in general|su perfil|his profile|sobre mi|about page|habilidades|skills)\b/;
  const asksAboutTechnology = /\b(?:stack|tecnolog\w*|frameworks?|lenguajes?|languages?|cms|bases? de datos|databases?|usa[nr]?|utiliza[nr]?|uses?|skills|habilidades)\b/;
  return refersToUlises.test(text) && refersToProfile.test(text) && asksAboutTechnology.test(text);
}

function asksToReviewAnswer(request) {
  const text = requestText(request);
  return /\b(?:te (?:confundiste|equivocaste)|did you (?:confuse|mix up|mean)|are you (?:sure|certain)|estas segur[oa]|de (?:donde|que fuente) (?:sacaste|obtuviste)|where did you (?:get|find)|por que dijiste|why did you say)\b/.test(text)
    || /^(?:segur[oa]|really|en serio)$/.test(text);
}

function refersToEarlierClaim(request) {
  const text = requestText(request);
  const bareChallenge = /^(?:segur[oa]|estas segur[oa]|en serio|realmente|(?:no )?te (?:confundiste|equivocaste)|really|are you (?:sure|certain)|did you (?:get it wrong|mix (?:it|them) up)|is (?:that|it) (?:really )?(?:right|correct|true|accurate|in (?:the )?(?:docs|documentation)))(?: (?:de eso|about that))?$/;
  const sourceOfReference = /^(?:de (?:donde|que fuente) (?:sacaste|obtuviste) (?:eso|esa informacion|ese dato|esa afirmacion)|where did you (?:get|find) (?:that|it|that (?:information|claim)))$/;
  const reassignment = /^(?:(?:no )?te (?:confundiste|equivocaste)[,;?¿. ]+(?:y )?)?(?:es[ea] es (?:el|la) (?:stack|lista)|(?:is|isn['’]t) that (?:the|his) (?:stack|list)|that(?: is|['’]s) (?:the|his) (?:stack|list))\b/;
  return bareChallenge.test(text) || sourceOfReference.test(text) || reassignment.test(text);
}

function asksAboutEarlierTechnicalChoice(request) {
  const text = requestText(request);
  const spanish = /^(?:y )?(?:que|cual(?:es)?) (?:otr[ao]s? )?(?:alternativas?|opcion(?:es)?|version(?:es)?)(?: (?:se )?(?:consider\w*|descart\w*|evalu\w*|elig\w*|us\w*|utiliz\w*))?$/;
  const english = /^(?:and )?(?:what|which) (?:other )?(?:alternatives?|options?|versions?)(?: (?:did (?:they|he|you) (?:consider|rule out|reject|choose|use)|(?:was|were) (?:considered|ruled out|rejected|chosen|used)))?$/;
  return spanish.test(text) || english.test(text);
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
  const isCurrentSpan = (value) => {
    if (typeof value !== "string" || value.length > MAX_CHAT_MESSAGE_LENGTH) return false;
    const phrase = requestText(value);
    return Boolean(phrase) && new RegExp(`(?<![\\p{L}\\p{N}])${RegExp.escape(phrase)}(?![\\p{L}\\p{N}])`, "u").test(currentText);
  };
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
    return { topic: input.topic, ...context, ...(input.verify && input.previousAssistant && !input.dates?.length
      ? { reviewingPreviousAnswer: true } : {}) };
  }

  const turnTool = tool({
    description: "Classify the intent of the visitor's current message before consulting earlier turns.",
    inputSchema: jsonSchema({
      type: "object",
      properties: {
        intent: { type: "string", enum: intents },
        request: { type: "string", maxLength: MAX_CHAT_MESSAGE_LENGTH, description: "The verbatim substantive request. For greet, empty or the visitor's verbatim greeting or check-in. Empty for other intents." },
        socialRequest: { type: "string", maxLength: MAX_CHAT_MESSAGE_LENGTH, description: "For a request that also includes a social check-in about Bug, copy that check-in verbatim here, separately from the substantive request." },
        reply: { type: "string", maxLength: 150, description: "A short natural reply for greet, acknowledge, or the check-in in socialRequest on a mixed turn. Answer a requested scale directly. Use the chat language. Empty when no social reply applies." },
        verify: { type: "boolean", description: "For a request that challenges a factual answer or asks where an earlier claim came from." },
      },
      required: ["intent", "request", "reply"],
      additionalProperties: false,
    }, {
      validate(value) {
        if (!hasOnlyFields(value, ["intent", "request", "socialRequest", "reply", "verify"]) || !intents.includes(value.intent)
          || typeof value.request !== "string" || value.request.length > MAX_CHAT_MESSAGE_LENGTH
          || (value.verify !== undefined && typeof value.verify !== "boolean")) {
          return invalidInput("Invalid visitor intent.");
        }

        const hasRequest = value.intent === "request";
        const canQuote = hasRequest || value.intent === "greet";
        if ((hasRequest || value.request !== "") && (!canQuote || !isCurrentSpan(value.request))) {
          return invalidInput("The request must come from the current message.");
        }
        const request = hasRequest ? normalizedText(value.request) : "";
        const hasCheckIn = hasRequest && isCurrentSpan(value.socialRequest) && !requestText(value.socialRequest).includes(requestText(request));
        const reply = socialReply(value.reply, hasCheckIn ? "greet" : value.intent);
        const verify = hasRequest && (value.verify || asksToReviewAnswer(request) || refersToEarlierClaim(request));
        return { success: true, value: { intent: value.intent, request, ...(reply ? { reply } : {}), ...(verify ? { verify } : {}) } };
      },
    }),
    execute(input) {
      decisions.push(input);
      return input;
    },
  });

  const siteTool = tool({
    description: "Resolve the current request. Use earlier turns to identify a referenced subject or a claim the visitor wants checked.",
    inputSchema: jsonSchema({
      type: "object",
      properties: {
        action: { type: "string", enum: contextActions },
        topic: { type: "string", enum: [...topics, "none"], description: "The site section for lookup. Use none for other actions." },
        request: { type: "string", maxLength: MAX_CHAT_MESSAGE_LENGTH, description: "Copy the request from the classify_turn result verbatim." },
        query: { type: "string", maxLength: 160, description: "Brief topical search phrase for recommendations or about/theme. For technologies, an optional focus like 'PostgreSQL' to narrow the profile answer. Keep important names and useful synonyms. Resolve follow-ups from their subject." },
        contentType: { type: "string", enum: contentTypes, description: "For recommendations, choose article, project, or both according to the visitor's request." },
        section: { type: "string", enum: aboutSections, description: "For about, choose resume when asked to download the résumé, all for a general biography, or theme with a query for relevant experience and examples." },
        dates: dateTargetsSchema,
        includeProjects: { type: "boolean", description: "For about, true if the current request also asks for a portfolio list." },
        includeResumeDownload: { type: "boolean", description: "True if the current request also asks to share the résumé link." },
        resumeOnly: { type: "boolean", description: "For about or date requests, true when explicitly asking what the résumé says." },
        verify: { type: "boolean", description: "True when the visitor challenges an earlier factual answer or asks for its source. If the claim cannot be identified, use clarify." },
        projectTargets: projectTargetsSchema,
        projectFocus: { type: "string", maxLength: 160, description: "For project_details, the specific detail asked for, resolving short follow-ups (for example 'alternatives to the CMS'). A short label, not an answer or quotation." },
        includeSkills: { type: "boolean", description: "For project_details, true if the visitor also asks about Ulises's general skills or is comparing them to the project." },
      },
      required: ["action", "topic", "request"],
      additionalProperties: false,
    }, {
      validate(value) {
        if (!hasOnlyFields(value, routeFields) || !contextActions.includes(value.action) || !matchesRequest(value.request)) {
          return invalidInput("The route must match the classified request.");
        }
        const decision = getDecision();
        const { action, topic, query, contentType, section, dates, includeProjects, resumeOnly, includeResumeDownload, projectTargets, projectFocus, includeSkills } = value;
        if (value.verify !== undefined && typeof value.verify !== "boolean") return invalidInput("Invalid verification option.");
        const verify = Boolean(value.verify || decision.verify);
        const checksEarlierClaim = verify && refersToEarlierClaim(decision.request);
        const explicitDownload = asksForResumeDownload(currentTurn);
        const wantsProjects = Boolean(includeProjects) || asksForProjectList(currentTurn);
        const namesProfile = /\b(?:ulises|su perfil|his profile|sobre mi|about page|habilidades|skills|en general|in general)\b/.test(requestText(decision.request));
        const followsTechnicalChoice = asksAboutEarlierTechnicalChoice(decision.request);
        const previousQuestionToExtend = followsTechnicalChoice ? shortText(previousUserText, 600) : "";
        const followsSiteTechnology = asksForSiteTechnology(previousUserText)
          && (Boolean(checksEarlierClaim && previousAssistant) || followsTechnicalChoice);
        const wantsSiteTechnology = asksForSiteTechnology(decision.request) || followsSiteTechnology;
        const wantsProfileTechnology = asksForProfileTechnology(decision.request);
        const siteTechnology = {
          action: "lookup", topic: "project_details", request: decision.request, projectTargets: [{ kind: "site" }],
          includeResumeDownload: explicitDownload || Boolean(includeResumeDownload),
          includeSkills: Boolean(verify && namesProfile), verify,
          previousQuestion: previousUserText,
          previousAssistant: checksEarlierClaim ? previousAssistant : undefined,
          projectFocus: previousQuestionToExtend,
        };
        const profileTechnology = {
          action: "lookup", topic: "technologies", request: decision.request, verify,
          includeResumeDownload: explicitDownload || Boolean(includeResumeDownload),
        };
        if (action !== "lookup") {
          if (topic !== "none" || !hasOnlyFields(value, action === "clarify" ? ["action", "topic", "request", "verify"] : ["action", "topic", "request"])) {
            return invalidInput("A conversational route cannot select site content.");
          }
          if (wantsSiteTechnology) return { success: true, value: siteTechnology };
          if (wantsProfileTechnology) return { success: true, value: profileTechnology };
          if (explicitDownload) return { success: true, value: {
            action: "lookup", topic: wantsProjects ? "projects" : "about", section: "resume", includeResumeDownload: true,
          } };
          return { success: true, value: { action: asksForDate(decision.request) ? "clarify" : action, verify } };
        }
        if (!topics.includes(topic)
          || (query !== undefined && (!["recommendations", "about", "technologies"].includes(topic) || typeof query !== "string" || query.length > 160))
          || (contentType !== undefined && (topic !== "recommendations" || !contentTypes.includes(contentType)))
          || (section !== undefined && (topic !== "about" || !aboutSections.includes(section)))
          || (topic === "about" && section !== undefined && !["theme", "resume"].includes(section) && Boolean(query?.trim()))
          || (dates !== undefined && (!(topic === "about" || topic === "projects") || !validDateTargets(dates)))
          || (includeProjects !== undefined && typeof includeProjects !== "boolean")
          || (includeResumeDownload !== undefined && typeof includeResumeDownload !== "boolean")
          || (resumeOnly !== undefined && (!(topic === "about" || dates?.length) || typeof resumeOnly !== "boolean"))
          || (topic === "project_details" ? !validProjectTargets(projectTargets) : projectTargets !== undefined)
          || (projectFocus !== undefined && (topic !== "project_details" || typeof projectFocus !== "string" || projectFocus.length > 160))
          || (includeSkills !== undefined && (topic !== "project_details" || typeof includeSkills !== "boolean"))) {
          return invalidInput("Invalid options for the selected site topic.");
        }
        if (checksEarlierClaim && !previousAssistant && !dates?.length) return { success: true, value: { action: "clarify", verify } };
        if (["technologies", "construction"].includes(topic) && wantsSiteTechnology) {
          return { success: true, value: siteTechnology };
        }
        if (!wantsSiteTechnology && wantsProfileTechnology && (topic === "construction" || (topic === "project_details" && !includeSkills))) {
          return { success: true, value: profileTechnology };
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
          previousAssistant: (checksEarlierClaim || (verify && dates?.length)) ? previousAssistant : undefined,
          previousQuestion: topic === "project_details" ? previousUserText : undefined,
          projectTargets,
          projectFocus: previousQuestionToExtend || normalizedText(projectFocus),
          includeSkills: includeSkills && (!verify || namesProfile),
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
    get request() { return getDecision()?.request; },
    get requestsDates() { return getDecision()?.intent === "request" && asksForDate(currentTurn); },
    get hasContext() { return results.size === 1; },
    get topic() { return results.values().next().value?.topic; },
    get supplement() { return results.values().next().value?.supplement; },
    get checkInReply() {
      const decision = getDecision();
      return decision?.intent === "request" ? decision.reply : undefined;
    },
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
