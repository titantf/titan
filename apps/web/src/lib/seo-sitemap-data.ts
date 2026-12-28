// The chunked sitemap's data (server only): the sections the nav lists and
// the switches allow, the API's listings (GET /api/seo/sitemap and
// /api/seo/sitemap/:type), the docs and the updates hub. Every read is a
// public read shared through Next's data cache.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
	SeoSitemapChunk,
	SeoSitemapIndex,
	SeoSitemapPage,
} from "@hype/contracts/seo-sitemap";
import {
	WEAPONDEX_PATH,
	type WeaponDexResponse,
	weaponPagePath,
} from "@hype/contracts/weapons/dex";

import { HELP_URL } from "@/components/core/docs-link";
import { updatesSitemap } from "@/components/updates/sitemap-entries";
import { sitemapPaths } from "@/config/sitemap-paths";
import { ENV } from "@/env";

import { apiGetPublic } from "./api";
import { DOCS_ROUTE } from "./docs/shared";
import { docsSource } from "./docs/source";
import { getFeatureFlags } from "./feature-flags";
import { getFeatureSwitches } from "./feature-switches";
import {
	COLLECTION_PAGES,
	collectionFileName,
	collectionListed,
	datedSections,
	newestOf,
	type SitemapFile,
	type SitemapTarget,
	type SitemapUrl,
	sectionPaths,
} from "./seo-sitemap";

const TRAILING_SLASH = /\/$/;

/** When this server started: stands in for the build time in dev and CI. */
const STARTED_AT = new Date().toISOString();

let imageBuiltAt: string | undefined;

/**
 * When the running build was made (static pages change only with a build): from
 * the image's public/build-info.json (scripts/build-info), read once. Never a
 * value of the build itself, which would empty the build cache (#991).
 */
export function builtAt(): string {
	imageBuiltAt ??= readBuiltAt();
	return imageBuiltAt;
}

function readBuiltAt(): string {
	try {
		const file = join(
			/* turbopackIgnore: true */ process.cwd(),
			"public",
			"build-info.json"
		);
		const info = JSON.parse(readFileSync(file, "utf8")) as { builtAt: string };
		return new Date(info.builtAt).toISOString();
	} catch {
		return STARTED_AT;
	}
}

/** The site's origin without a trailing slash. */
export const siteBase = () =>
	ENV.NEXT_PUBLIC_APP_URL.replace(TRAILING_SLASH, "");

export interface SitemapState {
	base: string;
	builtAt: string;
	/** Collection pages whose section is listed. */
	chunks: SeoSitemapChunk[];
	sections: SitemapUrl[];
	updates: SitemapUrl[];
}

/** Everything the index needs; throws when the API cannot answer. */
export async function loadSitemap(): Promise<SitemapState> {
	const base = siteBase();
	const [switches, flags, index, updates, dex] = await Promise.all([
		getFeatureSwitches(),
		getFeatureFlags(),
		apiGetPublic<SeoSitemapIndex>("/api/seo/sitemap"),
		updatesSitemap(base),
		apiGetPublic<WeaponDexResponse>("/api/weapons"),
	]);
	const pages = sectionPaths(sitemapPaths(switches, flags));
	const listed = new Set(pages);
	// The page of every weapon (#4586) goes with the list of them.
	const paths = listed.has(WEAPONDEX_PATH)
		? [...pages, ...dex.weapons.map(weaponPagePath)]
		: pages;
	const chunks = index.chunks.filter((c) => collectionListed(c.type, listed));
	const built = builtAt();
	const sections = datedSections(paths, chunks, newestOf(updates), built).map(
		(s) => ({ lastModified: s.lastModified, loc: `${base}${s.path}` })
	);
	return { base, builtAt: built, chunks, sections, updates };
}

/** The docs pages the nav links, so the sections file has them already. */
const DOCS_SECTIONS: readonly string[] = [DOCS_ROUTE, HELP_URL];

/** Every docs page that is no section, dated by the build. */
export function docsUrls(base: string, lastModified: string): SitemapUrl[] {
	return docsSource
		.getPages()
		.filter((page) => !DOCS_SECTIONS.includes(page.url))
		.map((page) => ({ lastModified, loc: `${base}${page.url}` }));
}

/** The files of the index, each with its newest URL date. */
export function indexFiles(state: SitemapState): SitemapFile[] {
	const files: SitemapFile[] = [];
	const add = (name: string, urls: SitemapUrl[]) => {
		const lastModified = newestOf(urls);
		if (lastModified) {
			files.push({ lastModified, name });
		}
	};
	add("sections", state.sections);
	add("docs", docsUrls(state.base, state.builtAt));
	add("updates", state.updates);
	for (const chunk of state.chunks) {
		files.push({
			lastModified: chunk.lastModified,
			name: collectionFileName(chunk.type, chunk.page),
		});
	}
	return files;
}

/** The URLs of one file, or null when the index has no such file. */
export async function fileUrls(
	state: SitemapState,
	target: SitemapTarget
): Promise<SitemapUrl[] | null> {
	if (target.kind === "static") {
		if (target.name === "sections") {
			return state.sections;
		}
		if (target.name === "docs") {
			return docsUrls(state.base, state.builtAt);
		}
		return state.updates;
	}
	const { page, type } = target;
	if (!state.chunks.some((c) => c.type === type && c.page === page)) {
		return null;
	}
	const { items } = await apiGetPublic<SeoSitemapPage>(
		`/api/seo/sitemap/${type}`,
		{ page }
	);
	const { path } = COLLECTION_PAGES[type];
	return items.map((item) => ({
		lastModified: item.lastModified,
		loc: `${state.base}${path(item.id)}`,
	}));
}
