import assert from "node:assert/strict";
import test from "node:test";
import { decodePath } from "../../i18n/decodePath.js";
import { getCanaryPageMessage } from "./canaryMessages.js";

const translate = (key, data = {}) => [key, ...Object.values(data)].join(" ");

test("a new sort or route gets a new timed message even with the same count", () => {
  const page = { pathname: "/projects", pageType: "projects", totalCount: 2, activeSort: "date-desc" };
  const initial = getCanaryPageMessage(page, translate, translate);
  const sorted = getCanaryPageMessage({ ...page, activeSort: "name-asc" }, translate, translate);
  const another = getCanaryPageMessage({ ...page, pathname: "/other" }, translate, translate);
  assert.equal(initial.summary, sorted.summary);
  assert.notEqual(initial.key, sorted.key);
  assert.notEqual(initial.key, another.key);
  assert.deepEqual(sorted.details, ["sortedBy alphabeticalAsc"]);
});

test("the summary can report both a content filter and a sort in an empty category", () => {
  const result = getCanaryPageMessage({
    pathname: "/search/diseño", pageType: "search", categoryName: "Diseño",
    totalCount: 0, activeType: "posts", activeSort: "name-desc",
  }, translate, translate);
  assert.equal(result.summary, "searchEmpty Diseño");
  assert.deepEqual(result.details, ["onlyPosts", "sortedBy alphabeticalDesc"]);
  assert.equal(result.duration, 4200);
});

test("encoded category URLs match their original slugs without decoding route separators", () => {
  assert.equal(decodePath("/search/dise%C3%B1o"), "/search/diseño");
  assert.equal(decodePath("dise%C3%B1o"), "diseño");
  assert.equal(decodePath("x%2Fy"), "x%2Fy");
  assert.equal(decodePath("100%"), "100%");
});
