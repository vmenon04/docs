// @ts-check
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// Written by scripts/collect.mjs: one sidebar group per project, overview first.
const projects = existsSync('./src/sidebar.json')
	? JSON.parse(readFileSync('./src/sidebar.json', 'utf8'))
	: [];

export default defineConfig({
	site: 'https://docs.vasumenon.com',
	markdown: {
		// Projects cite their sources with Markdown footnotes.
		remarkRehype: { footnoteLabel: 'References', footnoteLabelProperties: {} },
	},
	integrations: [
		starlight({
			title: 'Docs',
			description: 'Documentation for my open-source projects.',
			customCss: ['./src/styles/custom.css'],
			social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/vmenon04' }],
			sidebar: projects.map((/** @type {{ name: string, label: string }} */ project) => ({
				label: project.label,
				items: [{ autogenerate: { directory: project.name } }],
			})),
		}),
	],
});
