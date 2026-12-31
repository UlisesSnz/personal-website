import { defineField } from 'sanity';
import FlatCheckboxInput from '../components/FlatCheckboxInput';

export const readyToPublishField = defineField({
  name: 'readyToPublish',
  title: 'Ready to Publish',
  type: 'boolean',
  initialValue: false,
  options: {
    layout: 'checkbox',
    documentInternationalization: { exclude: true },
  },
  components: { input: FlatCheckboxInput },
});
