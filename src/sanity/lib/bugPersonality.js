import "server-only";

import { groq } from "next-sanity";
import { client } from "./client";

const bugPersonalityQuery = groq`*[_type == "siteSettings" && _id == "siteSettings"][0].bugPersonality{
  identity,
  personality,
  guidelines
}`;

export function getPublishedBugPersonality(signal) {
  return client.fetch(bugPersonalityQuery, {}, {
    perspective: "published",
    stega: false,
    useCdn: false,
    cache: "no-store",
    signal,
  });
}
