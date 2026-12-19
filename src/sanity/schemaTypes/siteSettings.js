import { CogIcon } from '@sanity/icons';
import { defineField, defineType } from 'sanity';

const capitalizationDescription = 'Al activarlo, cada palabra del título comienza con mayúscula. Al desactivarlo, se respeta el texto original.';

const siteSettings = defineType({
  name: 'siteSettings',
  title: 'Configuración',
  type: 'document',
  icon: CogIcon,
  fields: [
    defineField({
      name: 'capitalizeSpanishTitles',
      title: 'Capitalizar títulos en español',
      type: 'boolean',
      description: capitalizationDescription,
      initialValue: false,
    }),
    defineField({
      name: 'capitalizeEnglishTitles',
      title: 'Capitalizar títulos en inglés',
      type: 'boolean',
      description: capitalizationDescription,
      initialValue: false,
    }),
  ],
  preview: {
    prepare: () => ({ title: 'Configuración' }),
  },
});

export default siteSettings;
