import {
	cleanTitle,
	stateOfStatus,
	titleFromWatchPage,
	type VideoEmbedCheck,
	YOUTUBE_ID_RE,
	youtubeOembedUrl,
	youtubeWatchUrl,
} from "@/lib/video-embeds";

/**
 * GET /video-embeds/youtube/<id>: whether a YouTube video in a post may play
 * here, with its title (lib/video-embeds). Asked from the server because
 * YouTube only tells a refused video's title on its own watch page. Answers
 * stay in memory for a few hours, so a page full of videos asks YouTube once.
 */

const FETCH_TIMEOUT_MS = 8000;
const OEMBED_MAX_BYTES = 64 * 1024;
const PAGE_MAX_BYTES = 2 * 1024 * 1024;
const CACHE_ENTRIES = 600;
const CACHE_MS = 6 * 60 * 60 * 1000;
const UNKNOWN: VideoEmbedCheck = { state: "embed", title: null };

const cache = new Map<string, { at: number; check: VideoEmbedCheck }>();

function remember(id: string, check: VideoEmbedCheck) {
	cache.delete(id);
	cache.set(id, { at: Date.now(), check });
	while (cache.size > CACHE_ENTRIES) {
		const oldest = cache.keys().next().value;
		if (oldest === undefined) {
			break;
		}
		cache.delete(oldest);
	}
}

/** The body as text, or null when it runs past `max` bytes. */
async function readCapped(response: Response, max: number) {
	const reader = response.body?.getReader();
	if (!reader) {
		return "";
	}
	const parts: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: a stream reads in order
		const { done, value } = await reader.read();
		if (done) {
			break;
		}
		size += value.length;
		if (size > max) {
			await reader.cancel();
			return null;
		}
		parts.push(value);
	}
	return new TextDecoder().decode(Buffer.concat(parts));
}

const ask = (url: string) =>
	fetch(url, {
		headers: { "Accept-Language": "en", "User-Agent": "titan.tf video check" },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});

/** YouTube's answer, or null when it could not be asked. */
async function askYouTube(id: string): Promise<VideoEmbedCheck | null> {
	const response = await ask(youtubeOembedUrl(id));
	const state = stateOfStatus(response.status);
	if (state === "embed") {
		const body = await readCapped(response, OEMBED_MAX_BYTES);
		const title = body ? cleanTitle(JSON.parse(body)?.title) : null;
		return { state, title };
	}
	await response.body?.cancel();
	if (state === "link") {
		const page = await ask(youtubeWatchUrl(id)).catch(() => null);
		const html = page?.ok ? await readCapped(page, PAGE_MAX_BYTES) : null;
		return { state, title: html ? titleFromWatchPage(html) : null };
	}
	return state ? { state, title: null } : null;
}

const answer = (body: VideoEmbedCheck, maxAge: number) =>
	Response.json(body, {
		headers: {
			"Cache-Control": `public, max-age=${maxAge}, s-maxage=${maxAge}`,
		},
	});

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ id: string }> }
) {
	const { id } = await params;
	if (!YOUTUBE_ID_RE.test(id)) {
		return new Response("Not found", { status: 404 });
	}
	const hit = cache.get(id);
	if (hit && Date.now() - hit.at < CACHE_MS) {
		return answer(hit.check, 3600);
	}
	try {
		const found = await askYouTube(id);
		if (found) {
			remember(id, found);
			return answer(found, 3600);
		}
	} catch {
		// YouTube could not be asked: keep the player as it is.
	}
	return answer(UNKNOWN, 60);
}
