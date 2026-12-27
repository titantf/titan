/** The GIFs of the composers (#239): whether they are on, and which pictures move. */
import { GIFS_PATH, type GifConfig, isGifMediaUrl } from "@hype/contracts/gifs";

import { api } from "./api-client";

/** Whether GIFs are on, and KLIPY's key for browsers. For signed-in players. */
export const gifConfigQuery = {
	queryFn: () => api.get<GifConfig>(GIFS_PATH),
	queryKey: ["gifs", "config"],
	staleTime: 300_000,
} as const;

/** `.gif.webp` is the site's own smaller copy of a GIF, which moves too. */
const GIF_FILE_RE = /\.gif(?:\.webp)?(?:[?#]|$)/i;

/**
 * True for a picture that plays by itself: a .gif file, or anything from the
 * GIF provider. An uploaded animated WebP cannot be told from a photo.
 */
export const movesByItself = (url: string): boolean =>
	GIF_FILE_RE.test(url) || isGifMediaUrl(url);
