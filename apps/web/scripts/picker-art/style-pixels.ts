// What the pictures of an item's styles say, pixel by pixel (#7074): which two
// look the same, and where the paint goes. All pixels are RGBA, not multiplied
// by their alpha.

/** Pixels differ when one of their colours is this much apart, of 255, */
const APART = 14;
/** and pictures when more than this part of what they show does. */
const DIFFER = 0.01;
/** A paint that changes less than this, of 255, is the light's shine. */
const SHINE = 6;

/** What is clear has no colour to compare. */
const seen = (pixels: Uint8ClampedArray, at: number, channel: number) =>
	((pixels[at + channel] ?? 0) * (pixels[at + 3] ?? 0)) / 255;

/** Whether two pictures of the same size look the same. */
export function looksSame(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
	let shown = 0;
	let apart = 0;
	for (let at = 0; at < a.length; at += 4) {
		const coverA = a[at + 3] ?? 0;
		const coverB = b[at + 3] ?? 0;
		if (coverA < APART && coverB < APART) {
			continue;
		}
		shown += 1;
		const most = Math.max(
			Math.abs(coverA - coverB),
			...[0, 1, 2].map((channel) =>
				Math.abs(seen(a, at, channel) - seen(b, at, channel))
			)
		);
		if (most > APART) {
			apart += 1;
		}
	}
	return apart <= shown * DIFFER;
}

/**
 * Where the paint goes, as the alpha of a white picture: `white` and `black`
 * are the item painted in those. What black leaves as it is takes no paint,
 * and what it makes black is all paint. Null when it changes nothing.
 */
export function paintMask(
	white: Uint8ClampedArray,
	black: Uint8ClampedArray
): Uint8ClampedArray | null {
	const mask = new Uint8ClampedArray(white.length).fill(255);
	let any = false;
	for (let at = 0; at < white.length; at += 4) {
		const light = Math.max(
			white[at] ?? 0,
			white[at + 1] ?? 0,
			white[at + 2] ?? 0
		);
		const dark = Math.max(
			black[at] ?? 0,
			black[at + 1] ?? 0,
			black[at + 2] ?? 0
		);
		const takes = light - dark > SHINE ? 1 - dark / light : 0;
		mask[at + 3] = Math.round(takes * (white[at + 3] ?? 0));
		any ||= (mask[at + 3] ?? 0) > APART;
	}
	return any ? mask : null;
}

export interface Box {
	bottom: number;
	left: number;
	right: number;
	top: number;
}

/** The pixels that hold something, over all `pictures` of this width; null
 * when they are empty. Right and bottom are one past the last. */
export function shownIn(
	pictures: readonly Uint8ClampedArray[],
	width: number
): Box | null {
	const box: Box = {
		bottom: 0,
		left: width,
		right: 0,
		top: Number.POSITIVE_INFINITY,
	};
	for (const pixels of pictures) {
		for (let at = 0; at < pixels.length / 4; at += 1) {
			if ((pixels[at * 4 + 3] ?? 0) < APART) {
				continue;
			}
			const x = at % width;
			const y = Math.floor(at / width);
			box.left = Math.min(box.left, x);
			box.right = Math.max(box.right, x + 1);
			box.top = Math.min(box.top, y);
			box.bottom = Math.max(box.bottom, y + 1);
		}
	}
	return box.right > box.left ? box : null;
}
