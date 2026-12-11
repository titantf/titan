import { describe, expect, it } from "bun:test";

import { docsPageJsonLd } from "./json-ld";

const origins = {
	docs: "https://docs.example.com",
	site: "https://example.com",
};
const page = {
	description: "Send trade offers with items, credits and gems.",
	image: "/og/docs/economy/trading/image.png",
	path: "/docs/economy/trading",
	title: "Trading",
};

function graph(data: ReturnType<typeof docsPageJsonLd>) {
	return data["@graph"] as Record<string, unknown>[];
}

describe("docsPageJsonLd", () => {
	it("describes the page as a TechArticle in the site graph, with its breadcrumb", () => {
		const nodes = graph(docsPageJsonLd(page, origins));
		expect(nodes.map((node) => node["@type"])).toEqual([
			"Organization",
			"WebSite",
			"TechArticle",
			"BreadcrumbList",
		]);
		expect(nodes[0]?.url).toBe("https://example.com/");
		expect(nodes[2]).toMatchObject({
			"@id": "https://docs.example.com/docs/economy/trading#article",
			headline: "Trading",
			image: ["https://docs.example.com/og/docs/economy/trading/image.png"],
			publisher: { "@id": "https://example.com/#organization" },
		});
		expect(nodes[2] && "dateModified" in nodes[2]).toBe(false);
		const crumbs = nodes[3]?.itemListElement as Record<string, unknown>[];
		expect(crumbs.map((crumb) => crumb.item)).toEqual([
			"https://docs.example.com/",
			"https://docs.example.com/docs",
			"https://docs.example.com/docs/economy/trading",
		]);
	});

	it("states the Git date of the last change when there is one", () => {
		const nodes = graph(
			docsPageJsonLd(
				{ ...page, lastModified: new Date("2026-12-01T10:00:00Z") },
				origins
			)
		);
		expect(nodes[2]?.dateModified).toBe("2026-12-01T10:00:00.000Z");
	});
});
