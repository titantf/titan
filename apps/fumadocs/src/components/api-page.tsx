"use client";

import { createOpenAPIPage } from "fumadocs-openapi/ui";

/**
 * The API reference page (Fumadocs OpenAPI). No playground: the API sits on
 * another origin that only trusts the site itself, and a docs-side proxy would
 * forward players' credentials, so pages show schemas and request examples.
 */
export const OpenAPIPage = createOpenAPIPage({
	playground: { enabled: false },
	// Same themes as the MDX code blocks (source.ts): both pass WCAG AA.
	shikiOptions: {
		themes: {
			dark: "github-dark-default",
			light: "github-light-high-contrast",
		},
	},
});
