import MenuFilterControl from "@/components/Shared/MenuFilterControl";
import { CONTENT_SORT_OPTIONS } from "@/utils/contentSortOptions";
import { useTranslations } from 'next-intl';

const SortControls = ({
  activeSort,
  basePath,
  className = "",
  query = {},
}) => {
  const t = useTranslations('Filters');
  const options = CONTENT_SORT_OPTIONS.map(({ value, labelKey }) => ({
    value,
    label: t(labelKey),
    icon: value === 'date-desc' ? 'clock' : value === 'name-desc' ? 'arrowDown' : 'arrowUp',
  }));

  return (
    <MenuFilterControl
      activeValue={activeSort}
      ariaLabel={t('sortAria')}
      basePath={basePath}
      className={className}
      options={options}
      paramName="sort"
      query={query}
      triggerIcon="sort"
      triggerLabel={t('sort')}
    />
  );
};

export default SortControls;
