"use client";

import { type RefObject, useEffect } from "react";
import {
	type VideoEmbedCheck,
	youtubeIdOf,
	youtubeThumbUrl,
	youtubeWatchUrl,
} from "@/lib/video-embeds";
import { playerFor, VIDEO_FACADE, VIDEO_FACADE_SRC } from "@/lib/video-facade";

/** One question per video for the life of the page. */
const asked = new Map<string, Promise<VideoEmbedCheck | null>>();

function checkVideo(id: string): Promise<VideoEmbedCheck | null> {
	let pending = asked.get(id);
	if (!pending) {
		pending = fetch(`/video-embeds/youtube/${id}`)
			.then((r) => (r.ok ? (r.json() as Promise<VideoEmbedCheck>) : null))
			.catch(() => null);
		asked.set(id, pending);
	}
	return pending;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function icon(paths: string[], filled: boolean): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("aria-hidden", "true");
	for (const d of paths) {
		const path = document.createElementNS(SVG_NS, "path");
		path.setAttribute("d", d);
		if (filled) {
			path.setAttribute("fill", "currentColor");
		} else {
			path.setAttribute("fill", "none");
			path.setAttribute("stroke", "currentColor");
			path.setAttribute("stroke-width", "2");
			path.setAttribute("stroke-linecap", "round");
			path.setAttribute("stroke-linejoin", "round");
		}
		svg.append(path);
	}
	return svg;
}

function span(className: string, ...children: (Node | string)[]) {
	const el = document.createElement("span");
	el.className = className;
	el.append(...children);
	return el;
}

/**
 * The card that stands in for a player YouTube would only fill with "Video
 * unavailable": the video's still, its title and a link to watch it there.
 * Built from DOM nodes, so the title is text and never markup.
 */
export function videoLinkCard(id: string, title: string | null): HTMLElement {
	const card = document.createElement("a");
	card.className = "video-link-card";
	card.href = youtubeWatchUrl(id);
	card.target = "_blank";
	card.rel = "noopener noreferrer";
	const thumb = span(
		"video-link-thumb",
		span("video-link-play", icon(["M8 5.5v13l10.5-6.5z"], true))
	);
	thumb.style.backgroundImage = `url("${youtubeThumbUrl(id)}")`;
	const watch = span(
		"video-link-watch",
		"Watch on YouTube",
		icon(["M7 7h10v10", "M7 17 17 7"], false)
	);
	const text = span("video-link-text");
	if (title) {
		text.append(span("video-link-title", title));
	}
	text.append(watch);
	card.append(thumb, text);
	return card;
}

/** Where a YouTube player (or the still standing in for it) gets its video. */
const srcOf = (el: Element) =>
	el.getAttribute("src") ?? el.getAttribute(VIDEO_FACADE_SRC) ?? "";

const HIDDEN_SPOILER = '.spoiler:not([aria-expanded="true"])';

/** A press on a video's still loads its player in place (lib/video-facade). */
function onFacadePress(event: MouseEvent) {
	const { target } = event;
	const button =
		target instanceof Element
			? target.closest<HTMLElement>(`.${VIDEO_FACADE}`)
			: null;
	// In a hidden spoiler the press only reveals it (site/spoiler-html).
	if (!button || button.closest(HIDDEN_SPOILER)) {
		return;
	}
	const frame = playerFor(button);
	if (!frame) {
		return;
	}
	// Not a press on the open spoiler around it, which would close it.
	event.preventDefault();
	event.stopImmediatePropagation();
	const focused = document.activeElement === button;
	button.replaceWith(frame);
	if (focused) {
		frame.focus();
	}
}

/**
 * Swap each YouTube player in server HTML whose owner turned embedding off
 * for a link card, and drop players of videos that are gone. Players YouTube
 * allows, and every other host's, stay as they are. A video's still loads
 * its player when pressed.
 */
export function useVideoLinkCards(
	ref: RefObject<HTMLElement | null>,
	html: string
) {
	useEffect(() => {
		const root = ref.current;
		if (!(root && html)) {
			return;
		}
		let live = true;
		const videos = root.querySelectorAll(`iframe, .${VIDEO_FACADE}`);
		for (const frame of videos) {
			const id = youtubeIdOf(srcOf(frame));
			if (!id) {
				continue;
			}
			checkVideo(id).then((found) => {
				if (!(live && found && frame.isConnected) || found.state === "embed") {
					return;
				}
				const parent = frame.parentElement;
				const box = parent?.classList.contains("embed") ? parent : frame;
				if (found.state === "gone") {
					box.remove();
				} else {
					box.replaceWith(videoLinkCard(id, found.title));
				}
			});
		}
		root.addEventListener("click", onFacadePress);
		return () => {
			live = false;
			root.removeEventListener("click", onFacadePress);
		};
	}, [ref, html]);
}
