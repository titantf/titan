// Sitemap lines of every update entry (GET /api/updates/sitemap). A failed
// read leaves the entries out of this render and logs why; the next render
// (Next's data cache revalidates the read) brings them back. The section
// pages of the sitemap never wait on it.
import type { UpdatesSitemap } from "@hype/contracts/updates";
import type { MetadataRoute } from "next";

import { apiGetPublic } from "@/lib/api";

export async function updatesSitemap(
	base: string
): Promise<MetadataRoute.Sitemap> {
	try {
		const { items } = await apiGetPublic<UpdatesSitemap>(
			"/api/updates/sitemap"
		);
		return items.map((item) => ({
			changeFrequency: "monthly",
			lastModified: item.lastModified,
			url: `${base}${item.href}`,
		}));
	} catch (error) {
		console.error("[sitemap] update entries left out:", error);
		return [];
	}
}
