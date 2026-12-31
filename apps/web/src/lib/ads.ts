/**
 * Website ads (titantf/titan#953): which network is set up, which pages have
 * a slot, and who sees it. Pure, so bun can test it; the slot is
 * components/ads/ad-slot.tsx and /ads.txt is lib/ads-txt.ts.
 */

import type { Me } from "@/lib/types";

import { containerEnv, type RuntimeEnv, readRuntimeEnv } from "./runtime-env";

export type AdNetwork =
	| { client: string; kind: "adsense"; unit: string }
	| { kind: "nitro"; siteId: string };

/** Every slot is one medium rectangle: it fits a phone and a text column. */
export const AD_SIZE = { height: 250, width: 300 } as const;

// The ids end up in a script address, so nothing but their own shape passes.
const NITRO_SITE_ID = /^\d{1,10}$/;
const ADSENSE_CLIENT = /^ca-pub-\d{10,20}$/;
const ADSENSE_UNIT = /^\d{4,20}$/;

/**
 * The network from the running container's settings (lib/runtime-env.ts), or
 * null: nothing set, or a value that is not an id. Nitro wins over AdSense,
 * so one page never loads both.
 */
export function adNetwork(
	env: RuntimeEnv = process.env,
	original: RuntimeEnv | undefined = env === process.env
		? containerEnv()
		: undefined
): AdNetwork | null {
	const siteId = readRuntimeEnv("ADS_NITRO_SITE_ID", env, original);
	if (NITRO_SITE_ID.test(siteId)) {
		return { kind: "nitro", siteId };
	}
	const client = readRuntimeEnv("ADS_ADSENSE_CLIENT", env, original);
	const unit = readRuntimeEnv("ADS_ADSENSE_UNIT", env, original);
	if (ADSENSE_CLIENT.test(client) && ADSENSE_UNIT.test(unit)) {
		return { client, kind: "adsense", unit };
	}
	return null;
}

const UPDATE_LISTS: readonly string[] = ["/updates", "/blog"];

/**
 * The only pages with a slot, one each, below the content: two to read, three
 * to browse, all public and none about an account or money. A list of what is
 * allowed, so a new page never has an ad by accident. `id` names the slot at
 * the network and must stay the same.
 */
export const AD_PLACES: readonly { id: string; path: RegExp }[] = [
	{ id: "titan-updates", path: /^\/updates$/ },
	{ id: "titan-update", path: /^\/updates\/[^/]+$/ },
	{ id: "titan-blog-post", path: /^\/blog\/(?!(?:drafts|new)$)[^/]+$/ },
	// Statistics and its public tabs, not the one for staff.
	{
		id: "titan-stats",
		path: /^\/stats(?:\/(?:games|servers|players|chat))?$/,
	},
	{ id: "titan-maps", path: /^\/maps$/ },
];

/** The slot id of a requested path (its query aside), or null: no ad there. */
export function adPlaceOf(requestPath: string | null): string | null {
	const pathname = requestPath?.split("?", 1)[0] ?? "";
	if (UPDATE_LISTS.includes(pathname)) {
		return "titan-updates";
	}
	return AD_PLACES.find(({ path }) => path.test(pathname))?.id ?? null;
}

export interface AdRequest {
	/** The game's MOTD panel. */
	ingame: boolean;
	/** Titan Desktop: ad networks do not allow their ads inside an app. */
	launcher: boolean;
	network: AdNetwork | null;
	/** `x-request-path` as src/proxy.ts set it; null when it did not run. */
	requestPath: string | null;
	/** null: signed out, or the API did not answer. */
	viewer: Pick<Me, "ban" | "showAds"> | null;
}

/**
 * The ad this request gets, or null for no trace of one. Everything unknown
 * is a no: a visitor who is signed out has no age or Titan+ status, and an
 * older API sends no `showAds`.
 */
export function adFor({
	ingame,
	launcher,
	network,
	requestPath,
	viewer,
}: AdRequest): { id: string; network: AdNetwork } | null {
	if (!network || ingame || launcher) {
		return null;
	}
	if (viewer?.showAds !== true || viewer.ban) {
		return null;
	}
	const id = adPlaceOf(requestPath);
	return id ? { id, network } : null;
}
