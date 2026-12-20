import { defineArrayMember, defineField } from 'sanity';
import { ChartUpwardIcon } from '@sanity/icons';
import { languageField, localizedPreview } from './localization';

const profile = {
    name: "profile",
    title: "Profile",
    type: "document",
    fieldsets: [
        { name: "home", title: "Shown On Home Page" },
        { name: "about", title: "Shown On About Page" },
    ],
    fields: [
        languageField,
        defineField({
            name: "fullName",
            title: "Full Name",
            type: "string",
            validation: (rule) => rule.required(),
        }),
        defineField({
            name: "headline",
            title: "Headline",
            type: "string",
            description: "In one short sentence, what do you do?",
            fieldset: "home",
            validation: (Rule) => Rule.required().min(15).max(50),
        }),
        {
            name: "shortBiography",
            title: "Short Biography",
            type: "text",
            rows: 4,
            fieldset: "home",
        },
        {
            name: "resumeURL",
            title: "Upload Resume",
            type: "file",
            fieldset: "home",
        },
        {
            name: "profileImage",
            title: "Profile Image",
            type: "image",
            description: "Upload a profile picture",
            fieldset: "about",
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
            name: "fullBiography",
            title: "Full Biography",
            type: "array",
            fieldset: "about",
            of: [
                { 
                    type: "block" 
                },
                { 
                    type: "portableTable" 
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
            ],
        },
        defineField({
            name: "developerStatistic",
            title: "Developer Statistics",
            type: "array",
            description: "Add, edit or reorder the statistics shown on the About page in this profile's language.",
            fieldset: "about",
            of: [
                defineArrayMember({
                    name: "developerStatisticItem",
                    title: "Statistic",
                    type: "object",
                    icon: ChartUpwardIcon,
                    fields: [
                        defineField({
                            name: "value",
                            title: "Number",
                            type: "number",
                            validation: (Rule) => Rule.required().min(0).integer(),
                        }),
                        defineField({
                            name: "label",
                            title: "Label",
                            type: "string",
                            validation: (Rule) => Rule.required().custom((value) =>
                                value?.trim() ? true : "Enter a label."
                            ),
                        }),
                    ],
                    preview: {
                        select: { title: "label", value: "value" },
                        prepare: ({ title, value }) => ({
                            title: title || "Untitled statistic",
                            subtitle: value == null ? "Enter a number" : `${value}+`,
                        }),
                    },
                }),
            ],
        }),
        {
            name: "skills",
            title: "Skills",
            type: "array",
            description: "Add a list of skills",
            fieldset: "about",
            of: [{ type: "string" }],
        },
    ],
    preview: {
        select: { title: 'fullName', subtitle: 'headline', language: 'language' },
        prepare: localizedPreview,
    },
};

export default profile;
