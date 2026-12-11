import type { MetadataRoute } from "next";

import { ENV } from "@/env";

const TRAILING_SLASH = /\/$/u;

export default function robots(): MetadataRoute.Robots {
	const base = ENV.NEXT_PUBLIC_APP_URL.replace(TRAILING_SLASH, "");
	return {
		rules: {
			allow: "/",
			disallow: [
				"/admin",
				"/api/",
				"/settings",
				"/tickets",
				"/billing",
				"/orders",
				"/cart",
				"/notifications",
				"/login",
			],
			userAgent: "*",
		},
		sitemap: `${base}/sitemap.xml`,
	};
}
