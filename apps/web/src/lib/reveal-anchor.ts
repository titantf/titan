import { prefersReducedMotion } from "@/lib/a11y";

// Jump to a part of a page and light it up for a moment: the settings search
// (#740) and the staff console search (#1126) both land here after opening
// a page, before the page has drawn the part they found.

/** How long a found part stays lit after the jump. */
const FLASH_MS = 1800;
const FLASH = [
	"rounded-md",
	"bg-brand/10",
	"outline-2",
	"outline-brand/50",
	"outline-offset-2",
];
/** How long to wait for a page to draw the part before giving up. */
const WAIT_MS = 5000;
/** When to look again whether the part is still in view after the jump. */
const CHECK_MS = 900;
/** Without its row (not shown to this viewer), the card is shown instead. */
const CARD_AFTER_MS = 800;

export interface RevealTarget {
	/** The element to scroll to: the row, else its card. */
	anchor?: string;
	card?: string;
}

/** A field lights up as a whole, not just its box. */
const flashTarget = (element: HTMLElement) =>
	["INPUT", "TEXTAREA"].includes(element.tagName)
		? (element.closest<HTMLElement>("form, .space-y-1\\.5") ??
			element.parentElement ??
			element)
		: element;

const inView = (element: HTMLElement) => {
	const { bottom, top } = element.getBoundingClientRect();
	return bottom > 0 && top < window.innerHeight;
};

/** The middle of the window, or the top for what is taller than it (a card). */
export const blockOf = (
	{ offsetHeight }: Pick<HTMLElement, "offsetHeight">,
	room = window.innerHeight
): "center" | "start" => (offsetHeight > room ? "start" : "center");

/**
 * Scrolls to `anchor` once the page has drawn it, and lights it up. Returns
 * a stop function (for an effect's cleanup).
 */
export function reveal(target: RevealTarget): () => void {
	const started = performance.now();
	let frame = 0;
	let flash: ReturnType<typeof setTimeout> | undefined;
	let check: ReturnType<typeof setTimeout> | undefined;
	const tick = () => {
		const waited = performance.now() - started;
		const row = target.anchor ? document.getElementById(target.anchor) : null;
		const shown = row?.offsetParent ? row : null;
		const card =
			!shown && target.card && waited > CARD_AFTER_MS
				? document.getElementById(target.card)
				: null;
		const element = shown ?? card;
		if (!element) {
			if (waited < WAIT_MS) {
				frame = requestAnimationFrame(tick);
			}
			return;
		}
		const still = prefersReducedMotion();
		element.scrollIntoView({
			behavior: still ? "auto" : "smooth",
			block: blockOf(element),
		});
		// A closing drawer, or lists that load above it, can undo the jump.
		check = setTimeout(() => {
			if (!inView(element)) {
				element.scrollIntoView({ block: blockOf(element) });
			}
		}, CHECK_MS);
		const lit = flashTarget(element);
		lit.classList.add(...FLASH);
		flash = setTimeout(() => lit.classList.remove(...FLASH), FLASH_MS);
	};
	frame = requestAnimationFrame(tick);
	return () => {
		cancelAnimationFrame(frame);
		clearTimeout(check);
		clearTimeout(flash);
	};
}

/** The #anchor of an href, else undefined. */
export const anchorOf = (href: string): string | undefined => {
	const at = href.indexOf("#");
	return at === -1 ? undefined : href.slice(at + 1) || undefined;
};
