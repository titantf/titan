import type { MetadataRoute } from "next";

import { updatesSitemap } from "@/components/updates/sitemap-entries";
import { sitemapPaths } from "@/config/sitemap-paths";
import { ENV } from "@/env";
import { DOCS_ROUTE } from "@/lib/docs/shared";
import { docsSource } from "@/lib/docs/source";
import { getFeatureFlags } from "@/lib/feature-flags";
import { getFeatureSwitches } from "@/lib/feature-switches";

const TRAILING_SLASH = /\/$/;

/**
 * Public section pages from the nav, less any section the API holds off,
 * then every docs page and every entry of the updates hub.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
	const base = ENV.NEXT_PUBLIC_APP_URL.replace(TRAILING_SLASH, "");
	const [switches, flags, updates] = await Promise.all([
		getFeatureSwitches(),
		getFeatureFlags(),
		updatesSitemap(base),
	]);
	const sections: MetadataRoute.Sitemap = sitemapPaths(switches, flags).map(
		(path) => ({
			changeFrequency: path === "/" ? "hourly" : "daily",
			url: `${base}${path}`,
		})
	);
	// The docs home is a nav entry, so it is among the sections already.
	const docs: MetadataRoute.Sitemap = docsSource
		.getPages()
		.filter((page) => page.url !== DOCS_ROUTE)
		.map((page) => ({
			changeFrequency: "weekly",
			url: `${base}${page.url}`,
		}));
	return [...sections, ...docs, ...updates];
}
