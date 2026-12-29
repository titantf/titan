/**
 * Cover cards: a blog post or art contest with a banner shares that banner,
 * cropped to 1200x630 so the share tags carry its size and alt text. No
 * banner, a host the cards may not fetch, a picture too small to fill the card
 * or a failed read: a detail card with its title and first words. An update
 * always shares that card, with its picture whole in the panel. Records are
 * read like load.ts reads them: without a session, so a draft shares as the
 * site.
 */
import type { Contest } from "@hype/contracts/art-contests-schemas";
import type { UpdateEntry } from "@hype/contracts/updates";
import {
	UPDATE_SLUG_MAX,
	UPDATE_SLUG_RE,
} from "@hype/contracts/updates-limits";

import { apiGetPublic } from "@/lib/api";
import { DEFAULT_OG_IMAGE } from "@/lib/seo";
import { htmlText } from "@/lib/seo-schema";
import { firstText } from "@/lib/seo-schema-content";

import { type DetailCardModel, drawDetail } from "./detail-card";
import { picture } from "./images";
import { cardImage, defaultCard } from "./render";
import { clampText } from "./text";
import {
	CARD_CACHE,
	cardCacheControl,
	FAILED_CARD_CACHE,
	OG_CONTENT_TYPE,
	OG_REVALIDATE,
	OG_SIZE,
} from "./theme";

/** A banner, and the card to draw when there is none that fills the picture. */
export interface CoverModel {
	alt: string;
	card: DetailCardModel;
	src: string | null;
}

const COVER_CONTENT_TYPE = "image/jpeg";
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
/** Blog ids as the page takes them (an ObjectId, or an old numeric id). */
const BLOG_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** A banner enlarged more than this many times looks blurred: it goes in the panel. */
const MAX_UPSCALE = 2.5;
const TITLE_MAX = 90;
const TEXT_MAX = 200;
const DATA_URI = /^data:image\/jpeg;base64,/;

const read = <T>(path: string): Promise<T | null> =>
	apiGetPublic<T>(path, {}, { revalidate: OG_REVALIDATE }).catch(() => null);

const cover = (
	kind: string,
	record: {
		alt?: string | null;
		src: string | null | undefined;
		text?: string | null;
		title: string;
	}
): CoverModel => {
	const title = clampText(record.title, TITLE_MAX);
	const alt = record.alt?.trim() || title || DEFAULT_OG_IMAGE.alt;
	const src = record.src || null;
	return {
		alt,
		card: {
			alt,
			art: { kind: "cover", src },
			kind,
			text: clampText(record.text ?? "", TEXT_MAX) || null,
			title,
		},
		src,
	};
};

/** A published blog post (`/blog/<id>`). */
export async function loadBlogCover(
	id: string | undefined
): Promise<CoverModel | null> {
	if (!(id && BLOG_ID_RE.test(id))) {
		return null;
	}
	const data = await read<{
		blog?: {
			banner?: string | null;
			description?: string | null;
			html?: string | null;
			title: string;
		};
	}>(`/api/social/blog/${id}`);
	const blog = data?.blog;
	return blog
		? cover("Blog", {
				src: blog.banner,
				text: firstText(blog.description, htmlText(blog.html ?? "")),
				title: blog.title,
			})
		: null;
}

/** An art contest (`/contests/<id>`): the picture that won it, else its brief. */
export async function loadContestCover(
	id: string | undefined
): Promise<CoverModel | null> {
	if (!(id && OBJECT_ID_RE.test(id))) {
		return null;
	}
	const contest = await read<Contest>(`/api/contests/${id}`);
	const entry = contest?.winner?.entry;
	return contest
		? cover("Art contest", {
				alt: entry?.title,
				src: entry?.picture.url,
				text: contest.description,
				title: contest.title,
			})
		: null;
}

/**
 * The card of an update. Its cover is nearly always a picture of a page of the
 * site: cut to the card it lost its heading and nothing named the update, so
 * the card says what is new and shows the picture whole beside it.
 */
export function updateCover(
	entry: Pick<UpdateEntry, "cover" | "summary" | "title">
): CoverModel {
	const { alt, card } = cover("Update", {
		src: null,
		text: entry.summary,
		title: entry.title,
	});
	return {
		alt,
		card: { ...card, art: { kind: "shot", src: entry.cover?.url ?? null } },
		src: null,
	};
}

/** An update read on the hub (`/updates/<slug>`). */
export async function loadUpdateCover(
	slug: string | undefined
): Promise<CoverModel | null> {
	if (!(slug && slug.length <= UPDATE_SLUG_MAX && UPDATE_SLUG_RE.test(slug))) {
		return null;
	}
	const entry = await read<UpdateEntry>(`/api/updates/${slug}`);
	return entry ? updateCover(entry) : null;
}

/**
 * The one image of a cover card route (generateImageMetadata): a JPEG when
 * there is a banner, else the PNG of a card.
 */
export async function coverMetadata(model: Promise<CoverModel | null>) {
	const found = await model.catch(() => null);
	return [
		{
			alt: found?.alt ?? DEFAULT_OG_IMAGE.alt,
			contentType: found?.src ? COVER_CONTENT_TYPE : OG_CONTENT_TYPE,
			id: "card",
			size: OG_SIZE,
		},
	];
}

/** The banner cropped to the card, else a card with its title and text. */
export async function coverImage(
	model: Promise<CoverModel | null>
): Promise<Response> {
	const cacheControl = cardCacheControl(CARD_CACHE.cover);
	try {
		const found = await model;
		if (!found) {
			return await defaultCard(cacheControl);
		}
		const uri = await picture(found.src, {
			fit: "cover",
			format: "jpeg",
			maxUpscale: MAX_UPSCALE,
			...OG_SIZE,
		});
		if (!uri) {
			return await cardImage(
				Promise.resolve(found.card),
				drawDetail,
				CARD_CACHE.cover
			);
		}
		const bytes = Buffer.from(uri.replace(DATA_URI, ""), "base64");
		return new Response(new Uint8Array(bytes), {
			headers: {
				"cache-control": cacheControl,
				"content-type": COVER_CONTENT_TYPE,
			},
		});
	} catch (error) {
		console.error("[og] cover failed, sending the default card:", error);
		return await defaultCard(FAILED_CARD_CACHE);
	}
}
