"use client";

// Post insights (#790), the reader's side: a post or reply that stays on screen
// counts as a view of it, opening its author's profile from it counts as a
// profile visit, and a follow made from its author's hover card counts as a
// follow from the post. The server counts each reader once per post and day.
// Views carry where they happened (./view-source, #924).
import type { ProfileViewSource } from "@hype/contracts/profile-insights";
import { POST_VIEWS_MAX } from "@hype/contracts/social-insights";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { DWELL_MS, DWELL_THRESHOLDS, inSight } from "./dwell";
import { noteAuthorLink } from "./post-view-via";
import { notePath, postSource, sendCount, sendView } from "./view-source";

/** Views are sent in batches, at most this often. */
const FLUSH_MS = 4000;

/** Post cards, and the replies under them. */
const CARDS = "article[id^='post-'], [data-comment][id^='comment-']";
const POST_ID = /^(?:post|comment)-([a-f0-9]{24})$/u;
/**
 * Forum replies look the same but are counted by their thread. The comments
 * under a community vote are ordinary replies, and do count (#1923).
 */
const THREADS = /^\/forum(?!\/votes(?:\/|$))/u;
const PROFILE = /^\/u\/([^/?#]+)/u;

/** The post or reply a card shows, from its `post-<id>` or `comment-<id>`. */
const postIdOf = (el: Element | null) =>
	el ? (POST_ID.exec(el.id)?.[1] ?? null) : null;

const cardOf = (el: Element | null) =>
	el?.closest<HTMLElement>("article[id^='post-']") ?? null;

/**
 * The author's link of a card: its first profile link (the avatar). Links
 * to other players (mentions) don't count for the post.
 */
function authorLink(link: HTMLAnchorElement, card: HTMLElement) {
	const first = card.querySelector<HTMLAnchorElement>("a[href^='/u/']");
	return first !== null && first.pathname === link.pathname;
}

/** The author's profile link of a post card, from a click or hover in it. */
function authorTarget(target: EventTarget | null) {
	const link =
		target instanceof Element
			? target.closest<HTMLAnchorElement>("a[href^='/u/']")
			: null;
	const card = cardOf(link);
	const postId = postIdOf(card);
	if (!(link && card && postId && authorLink(link, card))) {
		return null;
	}
	const steamId = PROFILE.exec(link.pathname)?.[1];
	return steamId ? { postId, steamId } : null;
}

function watchCards() {
	const queued = new Map<string, ProfileViewSource>();
	const sent = new Set<string>();
	/** Weak, so a card that left with its page is not kept (#1819). */
	const timers = new WeakMap<Element, number>();
	const running = new Set<number>();
	let flushTimer = 0;

	const flush = () => {
		window.clearTimeout(flushTimer);
		flushTimer = 0;
		const batches = new Map<ProfileViewSource, string[]>();
		for (const [id, from] of queued) {
			batches.set(from, [...(batches.get(from) ?? []), id]);
			sent.add(id);
		}
		queued.clear();
		for (const [from, ids] of batches) {
			sendView("/api/social/posts/views", { from, ids });
		}
	};
	const queue = (id: string) => {
		if (
			sent.has(id) ||
			queued.has(id) ||
			THREADS.test(window.location.pathname)
		) {
			return;
		}
		queued.set(id, postSource());
		if (queued.size >= POST_VIEWS_MAX) {
			flush();
		} else if (!flushTimer) {
			flushTimer = window.setTimeout(flush, FLUSH_MS);
		}
	};

	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				const id = postIdOf(entry.target);
				const seen = inSight(entry);
				const timer = timers.get(entry.target);
				if (seen && id && timer === undefined) {
					const dwell = window.setTimeout(() => {
						running.delete(dwell);
						queue(id);
					}, DWELL_MS);
					running.add(dwell);
					timers.set(entry.target, dwell);
				} else if (!seen && timer !== undefined) {
					window.clearTimeout(timer);
					running.delete(timer);
					timers.delete(entry.target);
				}
			}
		},
		{ threshold: DWELL_THRESHOLDS }
	);
	const observed = new WeakSet<Element>();
	const scan = () => {
		for (const card of document.querySelectorAll(CARDS)) {
			if (!observed.has(card) && postIdOf(card)) {
				observed.add(card);
				observer.observe(card);
			}
		}
	};
	let scanFrame = 0;
	const mutations = new MutationObserver(() => {
		if (!scanFrame) {
			scanFrame = window.requestAnimationFrame(() => {
				scanFrame = 0;
				scan();
			});
		}
	});
	scan();
	mutations.observe(document.body, { childList: true, subtree: true });

	const onClick = (event: MouseEvent) => {
		const hit = authorTarget(event.target);
		if (hit) {
			noteAuthorLink(hit);
			sendCount(`/api/social/posts/${hit.postId}/profile-visit`);
		}
	};
	const onPointerOver = (event: PointerEvent) => {
		const hit = authorTarget(event.target);
		if (hit) {
			noteAuthorLink(hit);
		}
	};
	const onHide = () => flush();
	document.addEventListener("click", onClick, true);
	document.addEventListener("pointerover", onPointerOver, true);
	window.addEventListener("pagehide", onHide);
	return () => {
		flush();
		observer.disconnect();
		mutations.disconnect();
		window.cancelAnimationFrame(scanFrame);
		for (const timer of running) {
			window.clearTimeout(timer);
		}
		document.removeEventListener("click", onClick, true);
		document.removeEventListener("pointerover", onPointerOver, true);
		window.removeEventListener("pagehide", onHide);
	};
}

/** Mounted once for the whole site (providers.tsx). */
export function PostViewTracker() {
	const path = usePathname();
	useEffect(() => notePath(path), [path]);
	useEffect(() => {
		if (typeof IntersectionObserver === "undefined") {
			return;
		}
		return watchCards();
	}, []);
	return null;
}
