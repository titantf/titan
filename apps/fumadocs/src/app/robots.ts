import type { MetadataRoute } from "next";

import { docsUrl } from "@/lib/shared";

export default function robots(): MetadataRoute.Robots {
	return {
		rules: { allow: "/", disallow: ["/api/"], userAgent: "*" },
		sitemap: `${docsUrl}/sitemap.xml`,
	};
}
