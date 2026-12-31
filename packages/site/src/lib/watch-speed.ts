// The "Auto" of low performance mode, in the browser: what this device is and
// how fast its page draws. What counts as slow is in slow-device.ts.
import { rendererName } from "./renderer-name";
import { type Device, isWeakDevice, verdictOf } from "./slow-device";
import { deviceJudged } from "./when-judged";
import { whenUsable } from "./when-usable";

/** The first look at its speed waits until the page has loaded and settled. */
const FIRST_LOOK_MS = 8000;
const NEXT_LOOK_MS = 12_000;
const LOOK_LASTS_MS = 2000;
/** One gap this long is a sleeping or covered window, not a slow page. */
const ASLEEP_MS = 1000;

interface DeviceHints extends Navigator {
	connection?: { saveData?: boolean };
	deviceMemory?: number;
}

let fast: boolean | null = null;

/**
 * WebGL on a graphics card, not worked out by the processor. For 3D that has a
 * flat picture to fall back on, asked before its code loads, which can be
 * before `watchSpeed` has its answer.
 */
export function drawsFast(): boolean {
	if (fast === null) {
		const gl = document
			.createElement("canvas")
			.getContext("webgl2", { failIfMajorPerformanceCaveat: true });
		gl?.getExtension("WEBGL_lose_context")?.loseContext();
		fast = gl !== null;
	}
	return fast;
}

function readDevice(renderer: Device["renderer"]): Device {
	const hints: DeviceHints = navigator;
	return {
		cores: hints.hardwareConcurrency,
		memory: hints.deviceMemory,
		renderer,
		saveData: hints.connection?.saveData === true,
	};
}

/** Pictures a second for two seconds; null when the window was asleep. */
const countFrames = () =>
	new Promise<number | null>((resolve) => {
		const start = performance.now();
		let frames = 0;
		let previous = start;
		let slept = false;
		const count = (now: number) => {
			frames += 1;
			slept ||= now - previous > ASLEEP_MS;
			previous = now;
			if (now - start < LOOK_LASTS_MS) {
				requestAnimationFrame(count);
				return;
			}
			resolve(slept ? null : (frames * 1000) / (now - start));
		};
		requestAnimationFrame(count);
	});

/** A look counts only while the player is on this page. */
const watched = () =>
	document.visibilityState === "visible" && document.hasFocus();

/**
 * Calls `onSlow` once: for a weak device at once, while its page still loads
 * (every second before that is one at 10 to 30 pictures a second), or later for
 * a page that stays slow. Heavy 3D waits for this look (when-judged.ts). The
 * website (lib/lite-watch.ts) and the launcher (its lib/lite.ts) use it.
 */
export function watchSpeed(onSlow: () => void): () => void {
	const looks: number[] = [];
	let stopped = false;
	let timer: number | undefined;
	let forget: (() => void) | undefined;

	const look = async () => {
		const fps = watched() ? await countFrames() : null;
		if (stopped) {
			return;
		}
		if (fps !== null && watched()) {
			looks.push(fps);
		}
		const verdict = verdictOf(looks);
		if (verdict === "slow") {
			onSlow();
		} else if (verdict === "look") {
			timer = window.setTimeout(look, NEXT_LOOK_MS);
		}
	};
	timer = window.setTimeout(() => {
		look().catch(() => undefined);
	}, FIRST_LOOK_MS);
	const judge = (weak: boolean) => {
		if (stopped) {
			return;
		}
		if (weak) {
			stopped = true;
			window.clearTimeout(timer);
			onSlow();
		}
		deviceJudged();
	};
	/** The page stands still while it is asked itself, so not while it loads. */
	const calm = () =>
		new Promise<void>((resolve) => {
			if (!stopped) {
				forget = whenUsable(resolve);
			}
		});
	// What the browser says at once is enough for most weak devices.
	if (isWeakDevice(readDevice(""))) {
		judge(true);
	} else {
		rendererName(calm)
			.then((name) => judge(isWeakDevice(readDevice(name))))
			.catch(() => undefined);
	}

	return () => {
		stopped = true;
		forget?.();
		window.clearTimeout(timer);
	};
}
