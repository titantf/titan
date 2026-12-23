import { GALLERY_SETS, type GalleryPage } from "@hype/contracts/gallery";
import type { Route } from "next";

import { apiGetPublic, apiGetPublicForPage } from "@/lib/api";
import { EXTERNAL_LINKS } from "@/lib/external-links";

import { GalleryWall } from "./gallery-wall";
import { readWall, withNewPictures } from "./read-wall";
import type { GallerySet, GallerySetId } from "./types";
import { topOfShuffle } from "./wall-layout";

/** The stored versions of every picture: `<base>/<set>/<width>/<id>.webp`. */
export const GALLERY_BASE = "https://media.titan.tf/gallery";

/** Pictures in the page itself (two screens of tiles); the browser reads the rest. */
const FIRST = 96;

const TABS: Record<GallerySetId, { href: Route; title: string }> = {
	history: { href: "/history" as Route, title: "Titan history" },
	weare: { href: "/weare" as Route, title: "We are Titan" },
};

/**
 * The wall with the picture `photo` links to. Not on the shared copy: it can
 * be minutes old, so those added last are read again, past the cache
 * (public, no cookies). When that fails the wall opens without it.
 */
async function withLinked(set: GallerySet, photo?: string) {
	if (!photo || set.images.some((image) => image.id === photo)) {
		return set;
	}
	const fresh = await apiGetPublic<GalleryPage>(
		`/api/gallery/${set.id}`,
		{ limit: FIRST, order: "added" },
		{ revalidate: 0 }
	).catch(() => null);
	return fresh?.images.some((image) => image.id === photo)
		? withNewPictures(set, fresh)
		: set;
}

/**
 * /weare and /history: one picture wall, with the other as a tab. "We are
 * Titan" opens shuffled, with a new order every hour (the same on the server
 * and in the browser); `?photo=<id>` opens one picture.
 */
export async function WallPage({
	id,
	photo,
}: {
	id: GallerySetId;
	photo?: string;
}) {
	const walls = await Promise.all(
		// Through the shared cache of public reads (@hype/contracts/public-reads).
		GALLERY_SETS.map((wall) => readWall(wall, apiGetPublicForPage))
	);
	const set = await withLinked(
		walls.find((wall) => wall.id === id) as GallerySet,
		photo
	);
	const seed = Math.floor(Date.now() / 3_600_000);
	const linked = set.images.some((image) => image.id === photo)
		? photo
		: undefined;
	return (
		<GalleryWall
			base={GALLERY_BASE}
			initialPhoto={linked}
			key={id}
			seed={seed}
			set={
				id === "weare"
					? { ...set, images: topOfShuffle(set.images, seed, FIRST, linked) }
					: set
			}
			submitHref={EXTERNAL_LINKS.discord}
			tabs={walls.map((wall) => ({
				...TABS[wall.id],
				current: wall.id === id,
				total: wall.id === id ? set.total : wall.total,
			}))}
		/>
	);
}
