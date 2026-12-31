/**
 * What low performance mode's "Auto" asks (lib/lite-watch.ts):
 * is this a weak device, and are its pages clearly slow? Pure, so it is
 * tested without a browser (apps/web lib/slow-device.test.ts).
 */
export interface Device {
	/** Processor cores the browser reports. */
	cores: number | undefined;
	/** Memory in GB, rounded by the browser; only Chromium says it. */
	memory: number | undefined;
	/** The name of what draws 3D; null when the browser has no 3D at all. */
	renderer: string | null;
	/** The browser's data saver is on. */
	saveData: boolean;
}

/** Names of drivers that draw on the processor, not on a graphics card. */
export const SOFTWARE = /swiftshader|llvmpipe|software|basic render/i;

/** On <html>: the page's head found a weak device (early-lite.ts). */
export const EARLY_LITE = "data-lite-early";

export function isWeakDevice({
	cores,
	memory,
	renderer,
	saveData,
}: Device): boolean {
	const small =
		cores !== undefined && memory !== undefined && cores <= 4 && memory <= 4;
	return (
		saveData ||
		small ||
		(cores !== undefined && cores <= 2) ||
		(memory !== undefined && memory <= 2) ||
		renderer === null ||
		SOFTWARE.test(renderer)
	);
}

/** Below this many pictures a second a page is clearly slow. */
export const SLOW_FPS = 25;
/** So many slow looks in a row, about a minute, and Auto turns on. */
export const SLOW_LOOKS = 4;
/** So many looks without that, and it stops looking. */
export const ENOUGH_LOOKS = 12;

/** What to do after the looks so far (pictures a second, oldest first). */
export function verdictOf(looks: readonly number[]): "look" | "slow" | "stop" {
	const last = looks.slice(-SLOW_LOOKS);
	if (last.length === SLOW_LOOKS && last.every((fps) => fps < SLOW_FPS)) {
		return "slow";
	}
	return looks.length >= ENOUGH_LOOKS ? "stop" : "look";
}
