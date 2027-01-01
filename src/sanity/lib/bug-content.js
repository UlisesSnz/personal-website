import 'server-only';

import { defineQuery, groq } from 'next-sanity';
import { contentReadyToPublish, hideFromProjects, localizedFilter } from '../public-content-filters';

const PROJECTS_QUERY = defineQuery(groq`*[
  _type == "project" && ${localizedFilter} && defined(slug.current) &&
  ${contentReadyToPublish} && !${hideFromProjects}
] | order(date desc, _id asc)[0...5]{
  name,
  "slug": slug.current,
  shortDescription
}`);

const SKILLS_QUERY = defineQuery(groq`*[_type == "profile" && ${localizedFilter}][0].skillSections[]{
  title,
  skills
}`);

const publicContent = groq`*[
  _type in $types && ${localizedFilter} && defined(slug.current) && ${contentReadyToPublish} &&
  (_type != "project" || !${hideFromProjects})
]`;
const contentText = groq`[name, shortDescription, pt::text(description)]`;
const contentScores = groq`
  boost([name, shortDescription] match $entity, 2),
  ${contentText} match $entity,
  ${contentText} match $category,
  ${contentText} match $role,
  ${contentText} match $alias
`;
const rankedContent = groq`[_score > 0] | order(_score desc, date desc, _id asc)[0...6]{
  _type,
  name,
  "slug": slug.current,
  shortDescription,
  "body": pt::text(description)
}`;
const HYBRID_CONTENT_QUERY = defineQuery(groq`${publicContent}
  | score(${contentScores}, text::semanticSimilarity($intent)) ${rankedContent}
`);
const KEYWORD_CONTENT_QUERY = defineQuery(groq`${publicContent}
  | score(${contentScores}) ${rankedContent}
`);

const profile = groq`*[_type == "profile" && ${localizedFilter}][0]`;
const profileFields = groq`
  fullName,
  "biography": pt::text(fullBiography),
  skillSections[]{title, skills}
`;
const jobFields = groq`name, jobTitle, location, description, years{startYear, endYear}`;
const educationFields = groq`name, studyCenter, description, years{startYear, endYear}`;
const ABOUT_QUERY = defineQuery(groq`{
  $section in ["profile", "all"] => { "profile": ${profile}{${profileFields}} },
  $section in ["experience", "all"] => {
    "experience": *[_type == "job" && ${localizedFilter}] | order(years.startYear desc)[0...12]{${jobFields}}
  },
  $section in ["education", "all"] => {
    "education": *[_type == "education" && ${localizedFilter}] | order(years.startYear desc)[0...12]{${educationFields}}
  }
}`);

const publicAbout = groq`*[
  _type in ["profile", "job", "education"] && ${localizedFilter} &&
  (_type != "profile" || _id == ${profile}._id)
]`;
const aboutText = groq`[fullName, name, jobTitle, studyCenter, description, pt::text(fullBiography)]`;
const aboutScores = groq`
  ${aboutText} match $entity || skillSections[].skills[] match $entity,
  ${aboutText} match $category || skillSections[].skills[] match $category,
  ${aboutText} match $role || skillSections[].skills[] match $role,
  ${aboutText} match $alias || skillSections[].skills[] match $alias
`;
const rankedAbout = groq`[_score > 0] | order(_score desc, years.startYear desc, _id asc)[0...5]{
  _type,
  _type == "profile" => {${profileFields}},
  _type == "job" => {${jobFields}},
  _type == "education" => {${educationFields}}
}`;
const HYBRID_ABOUT_QUERY = defineQuery(groq`${publicAbout}
  | score(${aboutScores}, text::semanticSimilarity($intent)) ${rankedAbout}
`);
const KEYWORD_ABOUT_QUERY = defineQuery(groq`${publicAbout} | score(${aboutScores}) ${rankedAbout}`);

async function fetchPublished(query, params, signal) {
  const { client } = await import('./client');
  return client.fetch(query, params, {
    perspective: 'published',
    stega: false,
    useCdn: false,
    cache: 'no-store',
    signal,
  });
}

export function getPublishedBugProjects(locale, signal) {
  return fetchPublished(PROJECTS_QUERY, { locale }, signal);
}

export function getPublishedBugSkills(locale, signal) {
  return fetchPublished(SKILLS_QUERY, { locale }, signal);
}

async function rankedSearch(hybrid, lexical, { intent, ...params }, signal) {
  try {
    const deadline = AbortSignal.timeout(1500);
    return await fetchPublished(hybrid, { ...params, intent }, AbortSignal.any([signal, deadline]));
  } catch {
    signal.throwIfAborted();
    // A dataset can still be indexing, have embeddings disabled, or hit its semantic search quota.
    return fetchPublished(lexical, params, signal);
  }
}

export function searchPublishedContent(locale, types, search, signal) {
  return rankedSearch(HYBRID_CONTENT_QUERY, KEYWORD_CONTENT_QUERY, { locale, types, ...search }, signal);
}

export function searchPublishedArticles(locale, search, signal) {
  return searchPublishedContent(locale, ['article'], search, signal);
}

export function getPublishedAbout(locale, section, signal) {
  return fetchPublished(ABOUT_QUERY, { locale, section }, signal);
}

export function searchPublishedAbout(locale, search, signal) {
  return rankedSearch(HYBRID_ABOUT_QUERY, KEYWORD_ABOUT_QUERY, { locale, ...search }, signal);
}
