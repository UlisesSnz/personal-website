export function formatYearRange(years, presentLabel) {
  const { startYear, endYear } = years ?? {};
  if (!startYear) return '';

  if (endYear) {
    return startYear === endYear ? String(startYear) : `${startYear}-${endYear}`;
  }

  return presentLabel ? `${startYear}-${presentLabel}` : String(startYear);
}
