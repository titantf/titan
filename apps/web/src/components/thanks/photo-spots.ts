// Who stands where on the ready-made group photo (#1471): photo.json holds
// each guest's place in the order of guests.ts, taken in the same render as
// the picture (apps/web/scripts/thanks-photo). No three.js.

import type { TfClass } from "@hype/tf-stage";

import { GUESTS, guestKey } from "./guests";
import photo from "./photo.json";

/** The wide picture, or the upright one small screens get. */
export type PhotoSize = "desktop" | "phone";

/** A guest's place, as shares of the picture's width and height. */
export interface Spot {
	/** From just over their head to their feet. */
	tall: number;
	x: number;
	/** Just over their head. */
	y: number;
}

/** A stage wider than this shows the wide picture (thanks.css). */
const WIDE = 1.25;
/** Where a guest's face and belt are, as shares of `tall` from the top. */
const FACE = 0.14;
const BELT = 0.42;
/** How far off a guest still counts, as a share of `tall`, and at least
 * this far (CSS px), so a thumb finds the small ones. */
const REACH = 0.3;
const THUMB = 22;

const places: Readonly<Record<PhotoSize, readonly (readonly number[])[]>> =
	photo;

function spotsOf(size: PhotoSize): ReadonlyMap<string, Spot> {
	return new Map(
		GUESTS.map((guest, i): [string, Spot] => {
			const [x = 0, y = 0, tall = 0] = places[size][i] ?? [];
			return [guestKey(guest), { tall, x, y }];
		})
	);
}

export const SPOTS: Readonly<Record<PhotoSize, ReadonlyMap<string, Spot>>> = {
	desktop: spotsOf("desktop"),
	phone: spotsOf("phone"),
};

/** The class each guest stands as, on the photo and in 3D. */
export const PHOTO_CLASSES: ReadonlyMap<string, TfClass> = new Map(
	GUESTS.flatMap((guest, i): [string, TfClass][] => {
		const cls = photo.classes[i];
		return cls ? [[guestKey(guest), cls as TfClass]] : [];
	})
);

/** The guest at a point of the photo (CSS px of a `width` x `height` box):
 * the one whose face or chest is nearest, or null. */
export function guestAt(
	at: { x: number; y: number },
	{ height, width }: { height: number; width: number }
): string | null {
	const spots = SPOTS[width / Math.max(1, height) > WIDE ? "desktop" : "phone"];
	let best: string | null = null;
	let gap = Number.POSITIVE_INFINITY;
	for (const [key, { tall, x, y }] of spots) {
		const size = tall * height;
		const face = y * height + size * FACE;
		const belt = y * height + size * BELT;
		const nearest = Math.min(belt, Math.max(face, at.y));
		const away = Math.hypot(x * width - at.x, nearest - at.y);
		if (away < gap && away < Math.max(THUMB, size * REACH)) {
			gap = away;
			best = key;
		}
	}
	return best;
}
