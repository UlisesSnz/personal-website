import { groq } from 'next-sanity';

export const localizedFilter = groq`(
  language == $locale ||
  ($locale == "es" && !defined(language))
)`;

export const articleReadyToPublish = groq`coalesce(readyToPublish, false)`;
export const hideFromProjects = groq`coalesce(hideFromProjects, showInProjects == false)`;
export const contentReadyToPublish = groq`select(
  _type == "project" => coalesce(indexPage, readyToPublish, false),
  _type == "article" => ${articleReadyToPublish},
  true
)`;
