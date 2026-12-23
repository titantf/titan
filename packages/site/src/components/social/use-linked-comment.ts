"use client";

import { useEffect, useState } from "react";
import type { CommentsLayout } from "./comment-layout";
import { placeUnder } from "./comment-place";

const rowOf = (linked: string) =>
	document.querySelector(
		`[data-comment-id="${CSS.escape(linked.slice("comment-".length))}"]`
	);

/**
 * The comment a list must show: the one in the address (#comment-<id>), or
 * the one whose page the viewer comes back from. Once the list is there, it
 * is scrolled into view.
 */
export function useLinkedComment(
	listId: string,
	layout: CommentsLayout,
	loaded: boolean
) {
	const [place, setPlace] = useState({ back: false, linked: "" });
	useEffect(() => {
		const id = placeUnder(listId);
		const { hash } = window.location;
		setPlace(
			id
				? { back: true, linked: `comment-${id}` }
				: {
						back: false,
						// On a comment's own page the address points at that comment.
						linked: hash === `#comment-${listId}` ? "" : hash.slice(1),
					}
		);
	}, [listId]);
	const { back, linked } = place;
	useEffect(() => {
		if (!(loaded && linked.startsWith("comment-"))) {
			return;
		}
		const frame = window.requestAnimationFrame(() =>
			// Back on a page: the browser has put it where it was already.
			rowOf(linked)?.scrollIntoView({
				block: back && layout === "page" ? "nearest" : "center",
			})
		);
		return () => window.cancelAnimationFrame(frame);
	}, [back, layout, linked, loaded]);
	return { linked, marked: back ? "" : linked };
}
