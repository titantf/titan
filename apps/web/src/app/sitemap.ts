import type { MetadataRoute } from "next";

import { sitemapPaths } from "@/config/sitemap-paths";
import { ENV } from "@/env";
import { getFeatureFlags } from "@/lib/feature-flags";
import { getFeatureSwitches } from "@/lib/feature-switches";

const TRAILING_SLASH = /\/$/u;

/** Public section pages from the nav, less any section the API holds off. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
	const base = ENV.NEXT_PUBLIC_APP_URL.replace(TRAILING_SLASH, "");
	const [switches, flags] = await Promise.all([
		getFeatureSwitches(),
		getFeatureFlags(),
	]);
	return sitemapPaths(switches, flags).map((path) => ({
		changeFrequency: path === "/" ? "hourly" : "daily",
		url: `${base}${path}`,
	}));
}
