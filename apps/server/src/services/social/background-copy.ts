// Small copies of profile backgrounds that live on other sites (#1459). The
// copy is made when somebody asks for it and nothing about the player is
// changed or stored: the address is the one their profile already has, so
// nobody can make the API fetch an address of their own. The picture comes
// through the guarded fetcher of the link cards (public addresses only, the
// socket pinned, redirects checked again, a byte cap and a deadline), is known
// by its bytes, and is written again as WebP. Cloudflare keeps the answers; the
// copies kept here are for the next edge that asks.
import {
	backgroundCopyFile,
	hasBackgroundCopy,
} from "@hype/contracts/background-copy";
import { MEDIA_UPLOAD_LIMITS } from "@hype/contracts/media-uploads";
import { ProfileModel } from "@hype/db";
import { Image } from "bun";

import { isAnimated, sniffPicture } from "../page-background/sniff";
import { socialNotFound } from "./errors";
import { linkFetchDeps } from "./link-cards";
import {
	type FetchRequest,
	type FetchResult,
	guardedFetch,
} from "./news/fetch";
import { canViewProfile, type ProfileDocLean } from "./profiles";
import { shownBackground } from "./shown-background";
import type { Viewer } from "./viewer";

/** A phone's banner is 320 to 450 CSS pixels wide, on a sharp screen. */
export const COPY_WIDTH = 1024;
/** Only a picture eight times as tall as it is wide gets narrower than that. */
const COPY_HEIGHT = COPY_WIDTH * 8;
const QUALITY = 80;
/** Bounds of one copy. Security limits, not product settings. */
const SOURCE_MAX_BYTES = 12 * 1024 * 1024;
const SOURCE_TIMEOUT_MS = 8000;
/** Fetched at once; the next one gets the original. */
const MAX_MAKING = 6;
/** All the copies kept in memory. */
const KEPT_BYTES = 12 * 1024 * 1024;
/** A picture that cannot be copied is not tried again for this long. */
export const MISS_TTL_MS = 10 * 60_000;
const MISSES_MAX = 1000;

const USER_AGENT =
	"Mozilla/5.0 (compatible; TitanPictures/1.0; +https://titan.tf)";

export interface BackgroundCopyDeps {
	fetch: (req: FetchRequest) => Promise<FetchResult>;
	now: () => number;
}

const defaultDeps: BackgroundCopyDeps = {
	fetch: (req) => guardedFetch(req, linkFetchDeps),
	now: Date.now,
};

/** The copies, by the address of the picture. */
export function createBackgroundCopies(deps: BackgroundCopyDeps = defaultDeps) {
	const kept = new Map<string, Uint8Array>();
	const missed = new Map<string, number>();
	const making = new Map<string, Promise<Uint8Array | null>>();
	let keptBytes = 0;
	/** Pictures are decoded one after the other: a large one takes over 100 MB. */
	let turn: Promise<unknown> = Promise.resolve();

	const keep = (address: string, copy: Uint8Array) => {
		kept.set(address, copy);
		keptBytes += copy.byteLength;
		for (const [old, bytes] of kept) {
			if (keptBytes <= KEPT_BYTES) {
				break;
			}
			kept.delete(old);
			keptBytes -= bytes.byteLength;
		}
	};

	const miss = (address: string) => {
		if (missed.size >= MISSES_MAX) {
			missed.clear();
		}
		missed.set(address, deps.now() + MISS_TTL_MS);
	};

	const encode = (source: Uint8Array): Promise<Uint8Array> => {
		const job = turn.then(() =>
			new Image(source, { maxPixels: MEDIA_UPLOAD_LIMITS.stillPixels })
				.resize(COPY_WIDTH, COPY_HEIGHT, {
					fit: "inside",
					withoutEnlargement: true,
				})
				.webp({ quality: QUALITY })
				.bytes()
		);
		turn = job.catch(() => null);
		return job;
	};

	const make = async (address: string): Promise<Uint8Array | null> => {
		const answer = await deps.fetch({
			accept: "image/webp,image/png,image/jpeg",
			maxBytes: SOURCE_MAX_BYTES,
			timeoutMs: SOURCE_TIMEOUT_MS,
			url: address,
			userAgent: USER_AGENT,
		});
		if (answer.notModified) {
			return null;
		}
		const type = sniffPicture(answer.body);
		// One frame of a moving picture would stand still.
		if (!type || isAnimated(answer.body, type)) {
			return null;
		}
		return await encode(answer.body);
	};

	return {
		/**
		 * The WebP copy of the picture at `address`, or null when it cannot be
		 * read, moves, is no picture, or too many are being made. Never throws.
		 */
		copyOf(address: string): Promise<Uint8Array | null> {
			const hit = kept.get(address);
			if (hit) {
				kept.delete(address);
				kept.set(address, hit);
				return Promise.resolve(hit);
			}
			const running = making.get(address);
			if (running) {
				return running;
			}
			if (
				(missed.get(address) ?? 0) > deps.now() ||
				making.size >= MAX_MAKING
			) {
				return Promise.resolve(null);
			}
			const job = make(address)
				.catch(() => null)
				.then((copy) => {
					if (copy) {
						keep(address, copy);
					} else {
						miss(address);
					}
					return copy;
				})
				.finally(() => making.delete(address));
			making.set(address, job);
			return job;
		},
	};
}

/** The process's copies. */
export const backgroundCopies = createBackgroundCopies();

/**
 * The address of the background that `file` is the copy of. Not found when the
 * profile does not exist, is hidden from the viewer, or shows another
 * background by now.
 */
export async function copiedBackground(
	steamId: string,
	file: string,
	viewer: Viewer | null
): Promise<{ address: string; shared: boolean }> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ background: 1, "settings.privateProfile": 1, userId: 1 }
	).lean<Pick<ProfileDocLean, "background" | "settings" | "userId">>();
	const address = shownBackground(profile?.background);
	if (
		!(
			profile &&
			canViewProfile(profile, viewer) &&
			hasBackgroundCopy(address) &&
			backgroundCopyFile(address) === file
		)
	) {
		throw socialNotFound("This profile has no such background.");
	}
	return { address, shared: !profile.settings?.privateProfile };
}
