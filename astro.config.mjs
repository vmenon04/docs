// @ts-check
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';

// Written by scripts/collect.mjs: one sidebar group per project, overview first.
const projects = existsSync('./src/sidebar.json')
	? JSON.parse(readFileSync('./src/sidebar.json', 'utf8'))
	: [];

export default defineConfig({
	site: 'https://docs.vasumenon.com',
	// whoop was renamed vhoop on 2026-12-01, and vhoop Tether on 2026-12-03; keep the old links
	// working. Experiments were retired, so their page goes to the overview.
	redirects: Object.fromEntries(
		['whoop', 'vhoop'].flatMap((old) =>
			['', 'getting-started/', 'band/', 'architecture/', 'whoop-comparison/', 'experiments/'].map(
				(page) => [`/${old}/${page}`, `/tether/${page === 'experiments/' ? '' : page}`],
			),
		),
	),
	markdown: {
		// Projects cite their sources with Markdown footnotes.
		remarkRehype: { footnoteLabel: 'References', footnoteLabelProperties: {} },
	},
	integrations: [
		// Projects' ```mermaid blocks become diagrams, following the light or dark theme.
		// It must come before Starlight.
		mermaid({ autoTheme: true }),
		starlight({
			title: 'docs',
			description: 'Documentation for my open-source projects.',
			// The same icon as vasumenon.com.
			favicon: '/favicon.png',
			head: [
				{ tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: '32x32' } },
				{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
			],
			customCss: ['./src/styles/custom.css'],
			// Adds a link back to vasumenon.com before the header's icons.
			components: { SocialIcons: './src/components/SocialIcons.astro' },
			social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/vmenon04' }],
			sidebar: projects.map((/** @type {{ name: string, label: string }} */ project) => ({
				label: project.label,
				items: [
					{ autogenerate: { directory: project.name } },
					// Last in each project's group, small: its code.
					{
						label: 'source ↗',
						link: `https://github.com/vmenon04/${project.name}`,
						attrs: { class: 'source-link' },
					},
				],
			})),
		}),
	],
});
