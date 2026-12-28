"use client";

import { useEffect, useRef, useState } from "react";
import type { CommentsLayout } from "./comment-layout";
import { placeUnder } from "./comment-place";

const PREFIX = "comment-";

const rowOf = (id: string) =>
	document.querySelector(`[data-comment-id="${CSS.escape(id)}"]`);

/** The comment in the address; on a comment's own page, not that comment. */
const linkedIn = (hash: string, listId: string) =>
	hash === `#${PREFIX}${listId}` ? "" : hash.slice(1);

/**
 * The comment a list must show: the one in the address (#comment-<id>), or
 * the one whose page the viewer comes back from. Once its row is there, it
 * is scrolled into view. A link to another comment on the page that is open
 * (`followOnPage`) goes to that one.
 */
export function useLinkedComment(
	listId: string,
	layout: CommentsLayout,
	/** The comments of the list; undefined while they load. */
	rows: readonly { id: string }[] | undefined,
	/** Looks for a linked comment that is newer than the list, or older. */
	reload?: (id: string) => unknown
) {
	const [place, setPlace] = useState({ back: false, linked: "" });
	useEffect(() => {
		const look = () =>
			setPlace({
				back: false,
				linked: linkedIn(window.location.hash, listId),
			});
		const id = placeUnder(listId);
		if (id) {
			setPlace({ back: true, linked: `${PREFIX}${id}` });
		} else {
			look();
		}
		window.addEventListener("hashchange", look);
		return () => window.removeEventListener("hashchange", look);
	}, [listId]);
	const loaded = rows !== undefined;
	const there =
		rows?.some((row) => `${PREFIX}${row.id}` === place.linked) ?? false;
	useEffect(() => {
		if (!there) {
			return;
		}
		const { back, linked } = place;
		const frame = window.requestAnimationFrame(() =>
			// Back on a page: the browser has put it where it was already.
			rowOf(linked.slice(PREFIX.length))?.scrollIntoView({
				block: back && layout === "page" ? "nearest" : "center",
			})
		);
		return () => window.cancelAnimationFrame(frame);
	}, [layout, place, there]);
	// Once per link: a comment that was removed is not asked for again.
	const asked = useRef<object | null>(null);
	useEffect(() => {
		if (
			loaded &&
			!there &&
			place.linked.startsWith(PREFIX) &&
			asked.current !== place
		) {
			asked.current = place;
			reload?.(place.linked.slice(PREFIX.length));
		}
	}, [loaded, place, reload, there]);
	return { linked: place.linked, marked: place.back ? "" : place.linked };
}
