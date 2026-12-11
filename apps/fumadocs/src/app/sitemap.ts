import type { MetadataRoute } from "next";

import { docsUrl } from "@/lib/shared";
import { source } from "@/lib/source";

/** Every docs page (plus the landing page), as absolute URLs. */
export default function sitemap(): MetadataRoute.Sitemap {
	return [
		{ changeFrequency: "weekly", url: `${docsUrl}/` },
		...source.getPages().map((page) => ({
			changeFrequency: "weekly" as const,
			url: `${docsUrl}${page.url}`,
		})),
	];
}
