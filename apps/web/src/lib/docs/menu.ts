import type { Node } from "fumadocs-core/page-tree";
import type { ReactNode } from "react";

import { API_REFERENCE_URL } from "@/components/core/docs-link";

import { docsSource } from "./source";

/**
 * The docs menu, read from the page tree (`meta.json` of every folder in
 * apps/fumadocs/content/docs) as plain data a client component can take:
 * groups ("Basics", "Guides"), their pages and folders, and a folder's pages.
 */
export interface DocsMenuPage {
	/**
	 * Served by the docs app on its own titan.tf origin (the API reference):
	 * a plain link, still in the same tab.
	 */
	external?: boolean;
	/** The icon named in the page's frontmatter or the folder's meta.json. */
	icon?: ReactNode;
	title: string;
	url: string;
}

export interface DocsMenuEntry extends Omit<DocsMenuPage, "url"> {
	/** A folder's pages; empty for a single page. */
	pages: DocsMenuPage[];
	/** The page itself, or a folder's index page (some folders have none). */
	url?: string;
}

export interface DocsMenuGroup {
	entries: DocsMenuEntry[];
	/** The heading over the group; the first group (the docs home) has none. */
	title: string | null;
}

const text = (name: ReactNode): string =>
	typeof name === "string" ? name : "";

/** Every page below a folder, in menu order (nested folders are flattened). */
function folderPages(nodes: Node[]): DocsMenuPage[] {
	const pages: DocsMenuPage[] = [];
	for (const node of nodes) {
		if (node.type === "page") {
			pages.push({ title: text(node.name), url: node.url });
		} else if (node.type === "folder") {
			if (node.index) {
				pages.push({ title: text(node.name), url: node.index.url });
			}
			pages.push(...folderPages(node.children));
		}
	}
	return pages;
}

/** The API overview page; its reference pages are not pages of this site. */
const API_HOME = "/docs/api";

/**
 * One page per API route, generated from the API's OpenAPI description. The
 * docs app (apps/fumadocs) still serves those, on its own origin.
 */
const API_REFERENCE: DocsMenuPage = {
	external: true,
	title: "API reference",
	url: API_REFERENCE_URL,
};

export function docsMenu(): DocsMenuGroup[] {
	const groups: DocsMenuGroup[] = [{ entries: [], title: null }];
	for (const node of docsSource.getPageTree().children) {
		const group = groups.at(-1);
		if (node.type === "separator") {
			groups.push({ entries: [], title: text(node.name) });
		} else if (node.type === "page") {
			group?.entries.push({
				icon: node.icon,
				pages: [],
				title: text(node.name),
				url: node.url,
			});
		} else {
			group?.entries.push({
				icon: node.icon,
				pages: folderPages(node.children),
				title: text(node.name),
				url: node.index?.url,
			});
		}
	}
	for (const group of groups) {
		for (const entry of group.entries) {
			if (
				entry.url === API_HOME ||
				entry.pages.some((page) => page.url === API_HOME)
			) {
				entry.pages.push(API_REFERENCE);
			}
		}
	}
	return groups.filter((group) => group.entries.length > 0);
}

export interface DocsPlace {
	/** The page after this one in the menu. */
	next?: DocsMenuPage;
	/** The page before this one in the menu. */
	previous?: DocsMenuPage;
	/** The folder the page is in ("Casino"), when it is not the folder's index. */
	section?: DocsMenuPage;
}

/** Where the page at `url` sits in the menu: its folder and its neighbours. */
export function docsPlace(url: string): DocsPlace {
	const order: (DocsMenuPage & { section?: DocsMenuPage })[] = [];
	for (const group of docsMenu()) {
		for (const entry of group.entries) {
			const home = entry.url
				? { title: entry.title, url: entry.url }
				: undefined;
			if (home) {
				order.push(home);
			}
			for (const page of entry.pages.filter((item) => !item.external)) {
				order.push({ ...page, section: home ?? { title: entry.title, url } });
			}
		}
	}
	const at = order.findIndex((page) => page.url === url);
	if (at < 0) {
		return {};
	}
	const plain = (page?: DocsMenuPage) =>
		page ? { title: page.title, url: page.url } : undefined;
	return {
		next: plain(order[at + 1]),
		previous: plain(order[at - 1]),
		section: order[at]?.section,
	};
}
