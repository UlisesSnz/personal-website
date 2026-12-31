import { createElement } from 'react';
import { defineField, defineType, useFormValue } from 'sanity';
import FlatCheckboxInput from '../components/FlatCheckboxInput';
import { isUniqueSlugInLanguage, languageField, localizedPreview } from './localization';
import { readyToPublishField } from './readyToPublish';

function ProjectReadyToPublishInput(props) {
    const legacyVisibility = useFormValue(['readyToPublish']);
    return createElement(FlatCheckboxInput, { ...props, value: props.value ?? legacyVisibility });
}

function HideFromProjectsInput(props) {
    const previousShowInProjects = useFormValue(['showInProjects']);
    return createElement(FlatCheckboxInput, { ...props, value: props.value ?? (previousShowInProjects === false) });
}

const project = defineType({
    name: "project",
    title: "Project",
    description: "Project Schema",
    type: "document",
    fieldsets: [
        { name: 'visibility', title: 'Visibility' },
    ],
    fields: [
        languageField,
        {
            name: "name",
            title: "Name",
            type: "string",
            description: "Enter the name of the project",
        },
        defineField({
            name: "shortDescription",
            title: "Short Description",
            type: "text",
            rows: 3,
            validation: (rule) => rule.max(180).required(),
        }),
        defineField({
            name: "seo",
            title: "SEO",
            type: "seo",
        }),
        defineField({
            name: "slug",
            title: "Slug",
            type: "slug",
            description: "Add a custom slug for the URL or generate one from the name",
            options: { source: "name", isUnique: isUniqueSlugInLanguage },
            validation: (rule) => rule.required(),
        }),
        {
            name: "coverImage",
            title: "Cover Image",
            type: "image",
            description: "Upload a cover image for this project",
            options: { hotspot: true },
            fields: [
                {
                    name: "alt",
                    title: "Alt",
                    type: "string",
                },
            ],
        },
        {
            name: "githubUrl",
            title: "GitHub URL",
            type: "url",
        },
        {
            name: "projectUrl",
            title: "Project URL",
            type: "url",
        },
        {
            name: "description",
            title: "Description",
            type: "array",
            description: "Write a full description about this project",
            of: [
                {
                    type: "block"
                },
                {
                    type: "portableTable",
                },
                {
                    type: "portableVideo",
                },
                {
                    type: "code",
                    initialValue: {
                        language: "text",
                    },
                    options: {
                        withFilename: true,
                        languageAlternatives: [
                            { title: "Text", value: "text" },
                            { title: "Javascript", value: "javascript" },
                            { title: "Typescript", value: "typescript" },
                            { title: "TSX", value: "tsx" },
                            { title: "HTML", value: "html" },
                            { title: "CSS", value: "css" },
                            { title: "Bash", value: "bash", mode: "sh" },
                            { title: "NPM", value: "npm", mode: "sh" },
                            { title: "Yarn", value: "yarn", mode: "sh" },
                            { title: "PNPM", value: "pnpm", mode: "sh" },
                            { title: "Python", value: "python" },
                            { title: "JSON", value: "json" },
                        ],
                    },
                },
                {
                    type: "image",
                    options: { hotspot: true },
                    fields: [
                        {
                            name: "alt",
                            title: "Alt",
                            type: "string",
                        },
                        {
                            name: "caption",
                            title: "Caption",
                            type: "string",
                            description: "Optional caption shown below the image",
                            validation: (rule) => rule.max(180),
                        }
                    ]
                }
            ],
        },
        {
            name: "categories",
            title: "Categories",
            type: "array",
            of: [{ type: "reference", to: [{ type: "category" }], options: {
                filter: ({ document }) => ({
                    filter: 'language == $language',
                    params: { language: document.language },
                }),
            } }],
        },
        defineField({
            name: "date",
            title: "Date",
            type: "date",
            description: "Enter the date of the project",
            validation: (rule) => rule.required(),
            initialValue: () => new Date().toISOString().split('T')[0],
        }),
        // Keep previous selections available as fallbacks for existing projects.
        defineField({
            name: 'readyToPublish',
            type: 'boolean',
            hidden: true,
            readOnly: true,
            options: { documentInternationalization: { exclude: true } },
        }),
        defineField({ name: 'showInProjects', type: 'boolean', hidden: true, readOnly: true }),
        defineField({
            ...readyToPublishField,
            // Preserve the value previously stored by the indexing control.
            name: 'indexPage',
            fieldset: 'visibility',
            components: { input: ProjectReadyToPublishInput },
        }),
        defineField({
            name: 'hideFromProjects',
            title: 'Hide from Projects',
            type: 'boolean',
            fieldset: 'visibility',
            initialValue: false,
            options: { layout: 'checkbox' },
            components: { input: HideFromProjectsInput },
        }),
    ],
    preview: {
        select: { title: 'name', subtitle: 'date', media: 'coverImage', language: 'language' },
        prepare: localizedPreview,
    },
});

export default project;
