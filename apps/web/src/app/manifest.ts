import type { MetadataRoute } from "next";

import { SITE_NAME } from "@/lib/seo";
import { HOME_DESCRIPTION } from "@/lib/seo-site";

/**
 * Lets the site go on a home screen (#203). iPhones and iPads only allow
 * notifications there (#1532).
 */
export default function manifest(): MetadataRoute.Manifest {
	return {
		background_color: "#000000",
		description: HOME_DESCRIPTION,
		display: "standalone",
		icons: [
			{ sizes: "192x192", src: "/brand/app/icon-192.png", type: "image/png" },
			{ sizes: "512x512", src: "/brand/app/icon-512.png", type: "image/png" },
			{
				purpose: "maskable",
				sizes: "512x512",
				src: "/brand/app/icon-maskable-512.png",
				type: "image/png",
			},
		],
		id: "/",
		name: SITE_NAME,
		short_name: SITE_NAME,
		start_url: "/",
		theme_color: "#000000",
	};
}
