// Watches the scroll of the campaigns (titan#1860): tells which one is in view
// and which come near, keeps the screen still while campaigns above it get
// their steps, and keeps the campaign in view in the address.
import { scrollBehavior } from "@/lib/a11y";

import {
	campaignInView,
	deepestIn,
	PLACE_KEY,
	type Place,
	steadyIndex,
} from "./campaign-follow";

/** The scroll rests this long before the address follows it. */
const RESTED_MS = 150;
/** The page may still move by itself this long after a landing (Back). */
const SETTLES_MS = 1000;
/** The page a pressed link opens may take this long to come. */
const LEAVES_MS = 5000;
/** Farther than this many screens a picked campaign is there at once. */
const GLIDES = 3;

/** Anything a viewer scrolls or picks with. */
const INPUTS = ["wheel", "touchmove", "keydown", "pointerdown"] as const;

export interface Landing extends Place {
	/** Glide there when it is close (never with reduced motion). */
	smooth: boolean;
}

export interface Follower {
	/** Goes to a campaign and stays there until the viewer moves. */
	land: (landing: Landing) => void;
	/** The campaigns, or which of them have no steps yet, changed. */
	refresh: (blank: readonly string[]) => void;
	/** Lets go of the campaign it landed on. */
	release: () => void;
	stop: () => void;
	/** The page shows this query now. */
	sync: (query: string) => void;
}

interface Watcher {
	/** The viewer scrolls or presses something. */
	input: () => void;
	/** Campaigns without steps that come near the screen. */
	near: (ids: string[]) => void;
	view: (id: string) => void;
	/** The address names this campaign next. */
	wrote: (id: string) => void;
}

/** The address's query, written the way `useSearchParams` gives it. */
export const queryNow = (): string =>
	new URLSearchParams(window.location.search).toString();

const idOf = (slot: Element | undefined) =>
	(slot as HTMLElement | undefined)?.dataset.campaign;

const isBlank = (slot: HTMLElement) => slot.dataset.blank !== undefined;

const topOf = (element: Element) => element.getBoundingClientRect().top;

/** Where a campaign's top lands: its scroll margin. */
const landsAt = (slot: HTMLElement) =>
	Number.parseFloat(getComputedStyle(slot).scrollMarginTop) || 0;

/** How far down the page can be scrolled. */
const lowest = () =>
	Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

/** `stack`'s children are the campaigns, each with its id in `data-campaign`. */
export function followCampaigns(stack: HTMLElement, on: Watcher): Follower {
	const { pathname } = window.location;
	const root = document.documentElement;
	let shown = queryNow();
	let landing: Landing | null = null;
	let target = 0;
	let settles = 0;
	/** Until then a pressed link may still open its page. */
	let leaves = 0;
	let frame = 0;
	let timer = 0;
	/** What must not move, and where on the page it was. */
	let steady: { at: number; edge: () => number; of: Element } | null = null;

	const slots = () => [...stack.children] as HTMLElement[];

	const inView = () => {
		const all = slots();
		const held = landing && all.find((s) => idOf(s) === landing?.id);
		return (
			held ??
			all[
				campaignInView(all.map(topOf), {
					height: window.innerHeight,
					landsAt: all[0] ? landsAt(all[0]) : 0,
					left: lowest() - window.scrollY,
				})
			]
		);
	};

	/** Close, with every campaign on the way drawn: nothing moves under it. */
	const canGlide = (id: string) => {
		const all = slots();
		const viewed = inView();
		const to = all.findIndex((s) => idOf(s) === id);
		const from = viewed ? all.indexOf(viewed) : 0;
		const slot = all[to];
		return (
			slot !== undefined &&
			Math.abs(topOf(slot)) < GLIDES * window.innerHeight &&
			!all.slice(Math.min(from, to), Math.max(from, to) + 1).some(isBlank)
		);
	};

	const place = () => {
		const all = slots();
		const at = all.findIndex((s) => idOf(s) === landing?.id);
		const slot = all[at];
		if (!(landing && slot)) {
			landing = null;
			return;
		}
		// Steps shown by hand are folded again after Back: stay in the campaign.
		const next = all[at + 1];
		const deepest = deepestIn(
			next ? topOf(next) - topOf(slot) : null,
			landsAt(slot)
		);
		const offset = Math.min(landing.offset, Math.max(0, deepest));
		const top = window.scrollY + topOf(slot) - landsAt(slot) + offset;
		target = Math.min(lowest(), Math.max(0, top));
		if (Math.abs(window.scrollY - target) >= 1) {
			window.scrollTo({
				behavior: landing.smooth ? "smooth" : "instant",
				top: target,
			});
		}
	};

	/** Notes what must not move from here on. */
	const note = () => {
		// Above the list the page moves as any other.
		if (topOf(stack) >= 0) {
			steady = null;
			return;
		}
		const all = slots();
		const rows = all.map((s) => ({
			blank: isBlank(s),
			bottom: s.getBoundingClientRect().bottom,
		}));
		const slot = all[steadyIndex(rows, window.innerHeight)];
		const edge = slot
			? () => topOf(slot) + window.scrollY
			: () => stack.getBoundingClientRect().bottom + window.scrollY;
		steady = { at: edge(), edge, of: slot ?? stack };
	};

	/** Scrolls by as much as the page grew or shrank over the screen. */
	const hold = () => {
		if (landing || !steady?.of.isConnected) {
			return;
		}
		const by = steady.edge() - steady.at;
		if (Math.abs(by) >= 1) {
			window.scrollBy({ behavior: "instant", top: by });
		}
	};

	/** Keeps a landing while the page settles, and ends one scrolled away from. */
	const keep = () => {
		if (!landing) {
			return;
		}
		const there = Math.abs(window.scrollY - target) <= 2;
		if (landing.smooth) {
			landing.smooth = !there;
		} else if (performance.now() < settles) {
			place();
		} else if (!there) {
			landing = null;
		}
	};

	/** The campaign in view goes in the address, with the place in it. */
	const save = () => {
		const slot = inView();
		const id = idOf(slot);
		if (window.location.pathname !== pathname || !(slot && id)) {
			return;
		}
		// A new address now would call off the page that is on its way.
		const wait = leaves - performance.now();
		if (wait > 0) {
			timer = window.setTimeout(save, wait);
			return;
		}
		// The page has yet to take over the address it is at.
		if (queryNow() !== shown) {
			timer = window.setTimeout(save, RESTED_MS);
			return;
		}
		const url = new URL(window.location.href);
		const named = url.searchParams.get("set");
		// At the top of the page a plain address stays plain.
		if (named === null && !landing && topOf(stack) >= landsAt(slot)) {
			return;
		}
		const at: Place = {
			id,
			offset: Math.round(landsAt(slot) - topOf(slot)),
		};
		const state = { ...window.history.state, [PLACE_KEY]: at };
		if (named === id) {
			window.history.replaceState(state, "");
			return;
		}
		url.searchParams.set("set", id);
		on.wrote(id);
		// Without its mark the router takes the new address over.
		window.history.replaceState(
			{ ...state, __NA: undefined },
			"",
			`${url.pathname}${url.search}`
		);
	};

	const look = () => {
		frame = 0;
		hold();
		keep();
		note();
		const id = idOf(inView());
		if (id) {
			on.view(id);
		}
		window.clearTimeout(timer);
		timer = window.setTimeout(save, RESTED_MS);
	};
	const lookSoon = () => {
		frame ||= window.requestAnimationFrame(look);
	};

	const release = () => {
		if (landing) {
			landing = null;
			note();
		}
	};
	const input = () => {
		release();
		on.input();
	};
	/** A link is pressed: keep the place for Back, then leave the address. */
	const press = (event: Event) => {
		if (event.target instanceof Element && event.target.closest("a[href]")) {
			window.clearTimeout(timer);
			leaves = 0;
			save();
			leaves = performance.now() + LEAVES_MS;
		}
	};

	const near =
		typeof IntersectionObserver === "undefined"
			? null
			: new IntersectionObserver(
					(entries) => {
						const ids = entries.flatMap((entry) =>
							entry.isIntersecting ? (idOf(entry.target) ?? []) : []
						);
						if (ids.length > 0) {
							on.near(ids);
						}
					},
					{ rootMargin: "100% 0px" }
				);
	const sizes =
		typeof ResizeObserver === "undefined"
			? null
			: new ResizeObserver(() => {
					hold();
					place();
					note();
				});

	// `hold` does this in every browser, and only once.
	root.style.setProperty("overflow-anchor", "none");
	window.addEventListener("scroll", lookSoon, { passive: true });
	window.addEventListener("resize", lookSoon);
	window.addEventListener("click", press, { capture: true });
	for (const name of INPUTS) {
		window.addEventListener(name, input, { capture: true, passive: true });
	}

	return {
		land: (next) => {
			const glides = next.smooth && scrollBehavior() === "smooth";
			landing = { ...next, smooth: glides && canGlide(next.id) };
			settles = performance.now() + SETTLES_MS;
			place();
			lookSoon();
		},
		refresh: (blank) => {
			near?.disconnect();
			sizes?.disconnect();
			sizes?.observe(document.body);
			for (const slot of slots()) {
				sizes?.observe(slot);
				if (blank.includes(idOf(slot) ?? "")) {
					near?.observe(slot);
				}
			}
			if (!near && blank.length > 0) {
				on.near([...blank]);
			}
			lookSoon();
		},
		release,
		stop: () => {
			near?.disconnect();
			sizes?.disconnect();
			root.style.removeProperty("overflow-anchor");
			window.cancelAnimationFrame(frame);
			window.clearTimeout(timer);
			window.removeEventListener("scroll", lookSoon);
			window.removeEventListener("resize", lookSoon);
			window.removeEventListener("click", press, { capture: true });
			for (const name of INPUTS) {
				window.removeEventListener(name, input, { capture: true });
			}
		},
		sync: (query) => {
			shown = query;
		},
	};
}
