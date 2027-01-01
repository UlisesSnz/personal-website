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
      name: 'bugPersonality',
      title: 'Personalidad de Bug',
      description: 'Publica los ajustes para aplicarlos al chat en español e inglés.',
      type: 'object',
      fields: [
        defineField({
          name: 'identity',
          title: 'Identidad',
          description: 'Quién es Bug y qué papel tiene en el sitio.',
          type: 'text',
          rows: 2,
        }),
        defineField({
          name: 'personality',
          title: 'Personalidad',
          description: 'Los rasgos de Bug y cómo se expresa, por ejemplo con curiosidad, cercanía y humor ligero.',
          type: 'text',
          rows: 2,
        }),
        defineField({
          name: 'guidelines',
          title: 'Pautas',
          description: 'Instrucciones prácticas, como cuándo pedir una aclaración o cómo organizar una respuesta.',
          type: 'text',
          rows: 4,
        }),
      ],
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
