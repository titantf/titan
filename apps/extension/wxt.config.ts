import { defineConfig } from "wxt";

import { licenseNotices } from "../../scripts/supply/notices";
import { geckoSettings, resolveSiteOrigin } from "./lib/build-config";

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
	manifest: ({ browser, command, mode }) => {
		/** Origin of the titan.tf website (Next.js app proxying /api to the Hono server). */
		const siteOrigin = resolveSiteOrigin(process.env.WXT_PUBLIC_SITE_URL, {
			command,
			mode,
			// `wxt prepare` (postinstall) only generates types.
			prepare: process.argv.includes("prepare"),
		});
		return {
			action: { default_title: "titan.tf" },
			description: "titan.tf servers, balances and notifications at a glance.",
			// Extension pages with host access send the site's session cookie
			// (credentials: "include") and are exempt from CORS.
			host_permissions: [`${siteOrigin}/*`],
			name: "titan.tf",
			permissions: ["alarms"],
			...(browser === "firefox"
				? {
						browser_specific_settings: geckoSettings(
							process.env.WXT_FIREFOX_ID
						),
					}
				: {}),
		};
	},
	modules: ["@wxt-dev/module-react"],
	// THIRD_PARTY_NOTICES.txt next to each bundle (linked from the popup).
	vite: () => ({
		plugins: [licenseNotices({ product: "titan.tf browser extension" })],
	}),
});
