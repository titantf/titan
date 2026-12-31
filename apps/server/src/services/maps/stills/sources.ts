// Map stills (titantf/titan#969): what the backfill reads from Steam, the TF2
// Wiki and GameBanana. Steam's API and pictures and GameBanana are asked once a
// second, the Wiki once in 8 seconds (it answered 429 to one a second on the
// backfill of 22 Dec 2026), and a busy answer (429, 5xx) is tried again later.
// Workshop pages are the exception: steamcommunity.com also serves the Steam
// sign-in of the same server and answers 429 after about 25 pages at that
// speed. They go one a minute, and its first 429 ends them for this run; the
// next run goes on from there.

/** A plain client name: no contact details of anyone. */
const USER_AGENT = "titan-map-stills/1.0 (+https://titan.tf)";
/** The wait between two requests to a site. */
const GAP_MS = {
	community: 60_000,
	gamebanana: 1000,
	steam: 1000,
	wiki: 8000,
} as const;
const RETRY_WAIT_MS = 15_000;
const RETRIES = 2;
const TIMEOUT_MS = 60_000;
const HTTP_TOO_MANY = 429;
const HTTP_SERVER_ERROR = 500;
export const MAX_PAGE_BYTES = 5_000_000;
export const MAX_PICTURE_BYTES = 20_000_000;

/** `community` is steamcommunity.com, `steam` is Steam's API and pictures. */
export type Site = keyof typeof GAP_MS;

const lastAt = new Map<Site, number>();
/** steamcommunity.com said 429: nothing more is asked of it in this run. */
let communityClosed = false;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Waits until the site's gap has passed; throws when Steam closed its pages. */
async function politely(site: Site, url: string): Promise<void> {
	if (site === "community" && communityClosed) {
		throw new Error(`${url}: not asked, Steam answered 429 before`);
	}
	const since = Date.now() - (lastAt.get(site) ?? 0);
	if (since < GAP_MS[site]) {
		await wait(GAP_MS[site] - since);
	}
	lastAt.set(site, Date.now());
}

/** Worth another try: a 5xx, or a 429 from anyone but steamcommunity.com. */
function busy(site: Site, status: number): boolean {
	if (site === "community" && status === HTTP_TOO_MANY) {
		communityClosed = true;
		return false;
	}
	return status === HTTP_TOO_MANY || status >= HTTP_SERVER_ERROR;
}

/** The body of a GET (or a form POST), refused above `maxBytes`. */
export async function fetchBytes(
	site: Site,
	url: string,
	maxBytes: number,
	form?: URLSearchParams
): Promise<Uint8Array> {
	for (let attempt = 0; ; attempt += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one request at a time, tried again in turn.
		await politely(site, url);
		const response = await fetch(url, {
			body: form,
			headers: { "user-agent": USER_AGENT },
			method: form ? "POST" : "GET",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		}).catch((error: unknown) => error as Error);
		if (response instanceof Response && response.ok) {
			const bytes = new Uint8Array(await response.arrayBuffer());
			if (bytes.length > maxBytes) {
				throw new Error(`${url}: ${bytes.length} bytes, over ${maxBytes}`);
			}
			return bytes;
		}
		const why =
			response instanceof Response
				? `HTTP ${response.status}`
				: response.message;
		const again =
			!(response instanceof Response && !busy(site, response.status)) &&
			attempt < RETRIES;
		if (!again) {
			throw new Error(`${url}: ${why}`);
		}
		await wait(RETRY_WAIT_MS);
	}
}

const fetchJson = async <T>(
	site: Site,
	url: string,
	form?: URLSearchParams
): Promise<T> =>
	JSON.parse(
		new TextDecoder().decode(await fetchBytes(site, url, MAX_PAGE_BYTES, form))
	) as T;

/* -------------------------------------------------------------------------- */
/* Steam Workshop                                                             */
/* -------------------------------------------------------------------------- */

export interface WorkshopItem {
	id: string;
	/** The item's title picture, for a page without screenshots (#5305). */
	previewUrl: string | null;
	/** Unix seconds of the item's last update: a new one fetches again. */
	timeUpdated: number;
	title: string;
}

const DETAILS_URL =
	"https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/";
const DETAILS_BATCH = 100;
const TF2_APP_ID = 440;

interface DetailsReply {
	response?: {
		publishedfiledetails?: {
			consumer_app_id?: number;
			preview_url?: string;
			publishedfileid: string;
			result: number;
			time_updated?: number;
			title?: string;
		}[];
	};
}

/** The TF2 Workshop items of these ids (missing: gone, hidden or not TF2). */
export async function workshopItems(
	ids: readonly string[]
): Promise<Map<string, WorkshopItem>> {
	const out = new Map<string, WorkshopItem>();
	const unique = [...new Set(ids)];
	for (let at = 0; at < unique.length; at += DETAILS_BATCH) {
		const batch = unique.slice(at, at + DETAILS_BATCH);
		const form = new URLSearchParams({ itemcount: String(batch.length) });
		for (const [i, id] of batch.entries()) {
			form.set(`publishedfileids[${i}]`, id);
		}
		// biome-ignore lint/performance/noAwaitInLoops: one request a second.
		const reply = await fetchJson<DetailsReply>("steam", DETAILS_URL, form);
		for (const item of reply.response?.publishedfiledetails ?? []) {
			if (item.result === 1 && item.consumer_app_id === TF2_APP_ID) {
				out.set(item.publishedfileid, {
					id: item.publishedfileid,
					previewUrl: item.preview_url || null,
					timeUpdated: item.time_updated ?? 0,
					title: item.title?.trim() || item.publishedfileid,
				});
			}
		}
	}
	return out;
}

export const workshopPageUrl = (id: string) =>
	`https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`;

const SCREENSHOT =
	/highlight_strip_screenshot"[^>]*>\s*<img src="(https:\/\/images\.steamusercontent\.com\/ugc\/\d+\/[0-9A-F]+\/)/g;

/** The full-size screenshots on a Workshop page, in the page's order. */
export async function workshopScreenshots(id: string): Promise<string[]> {
	const page = new TextDecoder().decode(
		await fetchBytes("community", workshopPageUrl(id), MAX_PAGE_BYTES)
	);
	return [...new Set([...page.matchAll(SCREENSHOT)].map((m) => m[1] ?? ""))];
}

/* -------------------------------------------------------------------------- */
/* TF2 Wiki (the API only: the wiki's pages sit behind a bot check)           */
/* -------------------------------------------------------------------------- */

const WIKI_API = "https://wiki.teamfortress.com/w/api.php";
const WIKI_BATCH = 50;
const WIKI_LIST_LIMIT = 500;

const wikiUrl = (params: Record<string, string>) =>
	`${WIKI_API}?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`;

interface EmbeddedReply {
	continue?: { eicontinue?: string };
	query?: { embeddedin?: { title: string }[] };
}

/** English map pages: every page with a `{{Map infobox}}`, no translations. */
export async function wikiMapPages(): Promise<string[]> {
	const titles: string[] = [];
	let from: string | undefined;
	do {
		// biome-ignore lint/performance/noAwaitInLoops: the wiki pages its list.
		const reply: EmbeddedReply = await fetchJson<EmbeddedReply>(
			"wiki",
			wikiUrl({
				action: "query",
				eilimit: String(WIKI_LIST_LIMIT),
				einamespace: "0",
				eititle: "Template:Map infobox",
				list: "embeddedin",
				...(from ? { eicontinue: from } : {}),
			})
		);
		for (const page of reply.query?.embeddedin ?? []) {
			if (!page.title.includes("/")) {
				titles.push(page.title);
			}
		}
		from = reply.continue?.eicontinue;
	} while (from);
	return titles;
}

/** The wiki runs MediaWiki 1.31: no `rvslots`, the text is on the revision. */
interface ContentReply {
	query?: {
		pages?: { revisions?: { content?: string }[]; title: string }[];
	};
}

/** The wikitext of these pages, 50 a request; throws when no page has any. */
export async function wikiContents(
	titles: readonly string[]
): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	for (let at = 0; at < titles.length; at += WIKI_BATCH) {
		// biome-ignore lint/performance/noAwaitInLoops: one request in 8 seconds.
		const reply = await fetchJson<ContentReply>(
			"wiki",
			wikiUrl({
				action: "query",
				prop: "revisions",
				rvprop: "content",
				titles: titles.slice(at, at + WIKI_BATCH).join("|"),
			})
		);
		for (const page of reply.query?.pages ?? []) {
			const content = page.revisions?.[0]?.content;
			if (content) {
				out.set(page.title, content);
			}
		}
	}
	if (titles.length > 0 && out.size === 0) {
		throw new Error(
			`TF2 Wiki: no text for any of ${titles.length} pages, its answer may have changed`
		);
	}
	return out;
}

export interface WikiFile {
	/** The file's page on the wiki (the credit link). */
	descriptionUrl: string;
	height: number;
	/** SHA-1 of the file: a new upload of it fetches again. */
	sha1: string;
	url: string;
	width: number;
}

interface ImageInfoReply {
	query?: {
		pages?: {
			imageinfo?: {
				descriptionurl: string;
				height: number;
				sha1: string;
				url: string;
				width: number;
			}[];
			missing?: boolean;
		}[];
	};
}

/** Where a Wiki file is and how big; null when the wiki has no such file. */
export async function wikiFile(file: string): Promise<WikiFile | null> {
	const reply = await fetchJson<ImageInfoReply>(
		"wiki",
		wikiUrl({
			action: "query",
			iiprop: "url|size|sha1",
			prop: "imageinfo",
			titles: `File:${file}`,
		})
	);
	const info = reply.query?.pages?.[0]?.imageinfo?.[0];
	return info
		? {
				descriptionUrl: info.descriptionurl,
				height: info.height,
				sha1: info.sha1,
				url: info.url,
				width: info.width,
			}
		: null;
}

/* -------------------------------------------------------------------------- */
/* GameBanana (#1557)                                                         */
/* -------------------------------------------------------------------------- */

const GAMEBANANA_PICTURES = "https://images.gamebanana.com/img/ss/mods/";

interface ModReply {
	_aPreviewMedia?: { _aImages?: { _sFile?: string }[] };
	_aSubmitter?: { _sName?: string };
}

/** Who put a GameBanana mod up, and the file names of its screenshots. */
export async function gamebananaMod(
	id: string
): Promise<{ author: string; files: string[] }> {
	const reply = await fetchJson<ModReply>(
		"gamebanana",
		`https://gamebanana.com/apiv11/Mod/${id}?_csvProperties=_aSubmitter,_aPreviewMedia`
	);
	const author = reply._aSubmitter?._sName?.trim();
	if (!author) {
		throw new Error(`GameBanana mod ${id}: no author to credit`);
	}
	const files = (reply._aPreviewMedia?._aImages ?? []).flatMap((image) =>
		image._sFile ? [image._sFile] : []
	);
	return { author, files };
}

/** The mod's page: the credit link of its screenshots. */
export const gamebananaPageUrl = (id: string) =>
	`https://gamebanana.com/mods/${id}`;

/** A screenshot in full size. */
export const gamebananaPicture = (file: string) =>
	fetchBytes("gamebanana", `${GAMEBANANA_PICTURES}${file}`, MAX_PICTURE_BYTES);
