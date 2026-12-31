import { CONTENT_SORT_OPTIONS } from "../../utils/contentSortOptions.js";

export function getCanaryPageMessage(page, t, tFilters) {
  if (!page) return null;

  const { pageType, totalCount, categoryName, activeTags = [], activeType, activeSort, pathname } = page;
  const category = categoryName || t("categoryFallback");
  const empty = totalCount === 0;
  const sort = CONTENT_SORT_OPTIONS.find(({ value }) => value === activeSort);
  let summary;

  switch (pageType) {
    case "blog":
      summary = t("blogCount", { count: totalCount });
      break;
    case "projects":
      summary = t("projectCount", { count: totalCount });
      break;
    case "search":
      summary = empty ? t("searchEmpty", { category }) : t("searchCount", { count: totalCount, category });
      break;
    default:
      return null;
  }

  const details = [];
  if (activeTags.length) details.push(t("activeFilter", { tags: activeTags.join(", ") }));
  if (activeType === "projects") details.push(t("onlyProjects"));
  if (activeType === "posts") details.push(t("onlyPosts"));
  if (sort) details.push(t("sortedBy", { sort: tFilters(sort.labelKey) }));

  return {
    key: JSON.stringify([pathname, pageType, categoryName, totalCount, activeTags, activeType, activeSort]),
    summary,
    details,
    duration: empty ? 4200 : 2600,
  };
}
