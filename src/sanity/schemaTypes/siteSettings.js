import { CogIcon } from '@sanity/icons';
import { defineField, defineType } from 'sanity';

const capitalizationDescription = 'Capitalize the first letter of each word.';

const siteSettings = defineType({
  name: 'siteSettings',
  title: 'Settings',
  type: 'document',
  icon: CogIcon,
  fields: [
    defineField({
      // Keep the stored field name so previously saved settings still apply.
      name: 'hideBook',
      title: 'Hide Bug',
      type: 'boolean',
      initialValue: false,
    }),
    defineField({
      name: 'capitalizeSpanishTitles',
      title: 'Capitalize Spanish Titles',
      type: 'boolean',
      description: capitalizationDescription,
      initialValue: false,
    }),
    defineField({
      name: 'capitalizeEnglishTitles',
      title: 'Capitalize English Titles',
      type: 'boolean',
      description: capitalizationDescription,
      initialValue: false,
    }),
  ],
  preview: {
    prepare: () => ({ title: 'Settings' }),
  },
});

export default siteSettings;
