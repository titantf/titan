// From beUI's reaction picker (https://beui.dev/components/motion/reaction-picker),
// MIT licence: apps/web/src/components/beui/LICENSE. Kept: the picked reaction leaves the tray in
// an arc, and where it lands gives way like jelly and throws a few sparks.
// Written with the browser's own animations, so it needs no library.
import { prefersReducedMotion } from "@/lib/a11y";

const FLIGHT_MS = 460;
const LAND_MS = 420;
const SPARK_MS = 500;
const SPARKS = 8;
/** How far the sparks go, by turns. */
const REACH = [18, 13];
/** Points of the arc; between two of them it goes straight. */
const STEPS = 12;
/** How high the arc rises over the higher end. */
const RISE = 36;
const OVERSHOOT = "cubic-bezier(0.34, 1.56, 0.64, 1)";

/** The element id of the reactions on something. */
export const chipsId = (id: string) => `reactions-${id}`;

/** The chip of one reaction. */
const chipOf = (id: string, reaction: string): HTMLElement | undefined =>
	[
		...(document
			.getElementById(chipsId(id))
			?.querySelectorAll<HTMLElement>("[data-reaction]") ?? []),
	].find((chip) => chip.dataset.reaction === reaction);

function throwSparks(chip: HTMLElement) {
	const box = chip.getBoundingClientRect();
	for (let i = 0; i < SPARKS; i += 1) {
		const spark = document.createElement("i");
		spark.setAttribute("aria-hidden", "true");
		spark.className =
			"pointer-events-none fixed z-50 size-1 rounded-full bg-foreground/60";
		spark.style.left = `${box.left + box.width / 2 - 2}px`;
		spark.style.top = `${box.top + box.height / 2 - 2}px`;
		document.body.append(spark);
		const angle = (Math.PI * 2 * i) / SPARKS;
		const far = REACH[i % REACH.length] ?? 0;
		const to = `translate(${Math.cos(angle) * far}px, ${Math.sin(angle) * far}px) scale(0.2)`;
		spark.animate(
			[
				{ opacity: 1, transform: "none" },
				{ opacity: 0, transform: to },
			],
			{ duration: SPARK_MS, easing: "ease-out", fill: "forwards" }
		).onfinish = () => spark.remove();
	}
}

function land(chip: HTMLElement) {
	chip.animate(
		[
			{ transform: "scale(1.3, 0.78)" },
			{ transform: "scale(0.94, 1.08)" },
			{ transform: "none" },
		],
		{ duration: LAND_MS, easing: OVERSHOOT }
	);
	throwSparks(chip);
}

/** The points from one box to the other, over an arc, shrinking on the way. */
function arc(from: DOMRect, to: DOMRect): Keyframe[] {
	const x = to.left + to.width / 2 - (from.left + from.width / 2);
	const y = to.top + to.height / 2 - (from.top + from.height / 2);
	const top = Math.min(0, y) - RISE;
	const small = Math.min(1, to.height / from.height);
	return Array.from({ length: STEPS + 1 }, (_, i) => {
		const t = i / STEPS;
		// A quadratic curve whose middle point is over the way.
		const across = x * t;
		const down = 2 * (1 - t) * t * top + t * t * y;
		const size = 1 + (small - 1) * t;
		return {
			transform: `translate(${across}px, ${down}px) scale(${size})`,
		};
	});
}

/**
 * Sends a copy of `glyph` to the chip of `reaction` under `id`, which is on
 * the page a moment later. Where nothing may move, nothing flies.
 */
export function flyToChip(glyph: Element, id: string, reaction: string) {
	if (prefersReducedMotion() || typeof glyph.animate !== "function") {
		return;
	}
	const from = glyph.getBoundingClientRect();
	const copy = glyph.cloneNode(true) as HTMLElement;
	copy.setAttribute("aria-hidden", "true");
	Object.assign(copy.style, {
		height: `${from.height}px`,
		left: `${from.left}px`,
		margin: "0",
		pointerEvents: "none",
		position: "fixed",
		top: `${from.top}px`,
		width: `${from.width}px`,
		zIndex: "60",
	});
	// Two frames: React has drawn the new chip and the page has its layout.
	requestAnimationFrame(() =>
		requestAnimationFrame(() => {
			const chip = chipOf(id, reaction);
			const target = chip?.firstElementChild;
			if (!(chip && target)) {
				return;
			}
			document.body.append(copy);
			const flight = copy.animate(arc(from, target.getBoundingClientRect()), {
				duration: FLIGHT_MS,
				easing: "cubic-bezier(0.77, 0, 0.175, 1)",
				fill: "forwards",
			});
			const wait = target.animate([{ opacity: 0 }, { opacity: 0 }], {
				duration: FLIGHT_MS,
			});
			flight.oncancel = () => copy.remove();
			flight.onfinish = () => {
				copy.remove();
				wait.cancel();
				land(chip);
			};
		})
	);
}
