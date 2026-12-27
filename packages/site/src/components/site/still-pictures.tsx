"use client";

import { useEffect } from "react";

import { prefersReducedMotion, subscribeReducedMotion } from "@/lib/a11y";
import { movesByItself } from "@/lib/gifs";
import { pictureFrame } from "@/lib/picture-frame";

/** Set on a picture that shows one frame only. */
const MARK = "data-one-frame";
/**
 * These are left as they are: the picture the player opened in the viewer plays,
 * and a GIF of a post has a still frame of its own (photo-stack/still-frame.tsx).
 */
const LEFT_ALONE = ".mv-media img, img[data-still]";

const standsStill = (img: HTMLImageElement): boolean =>
	movesByItself(img.currentSrc) &&
	img.naturalWidth > 0 &&
	!img.matches(LEFT_ALONE) &&
	// The text being written is saved as it is on the page.
	!img.isContentEditable;

function release(img: HTMLImageElement) {
	if (img.hasAttribute(MARK)) {
		img.removeAttribute(MARK);
		img.style.removeProperty("content");
	}
}

/**
 * Holds every picture that plays by itself (an animated emote, a GIF) at one
 * frame while nothing may move, on all pages at once. No CSS rule can stop
 * such a picture, so it shows a drawing of that frame instead; its address,
 * size and place in the page stay as they are.
 */
function holdStill(): () => void {
	let still = false;

	const hold = async (img: HTMLImageElement) => {
		const src = img.currentSrc;
		const frame = standsStill(img) ? await pictureFrame(img) : null;
		// Another picture took its place meanwhile: that one loads by itself.
		if (!still || img.currentSrc !== src) {
			return;
		}
		if (frame) {
			img.setAttribute(MARK, "");
			img.style.setProperty("content", frame);
		} else {
			release(img);
		}
	};
	const see = (img: HTMLImageElement) => {
		hold(img).catch(() => undefined);
	};
	const onLoad = ({ target }: Event) => {
		if (target instanceof HTMLImageElement) {
			see(target);
		}
	};
	const stop = () => {
		still = false;
		document.removeEventListener("load", onLoad, true);
		for (const img of document.images) {
			release(img);
		}
	};
	const check = () => {
		if (prefersReducedMotion() === still) {
			return;
		}
		if (still) {
			stop();
			return;
		}
		still = true;
		// A load is told to the picture alone, so it is caught on its way down.
		document.addEventListener("load", onLoad, true);
		for (const img of document.images) {
			if (img.complete) {
				see(img);
			}
		}
	};

	check();
	const unsubscribe = subscribeReducedMotion(check);
	return () => {
		unsubscribe();
		stop();
	};
}

/** Mounted once, in components/providers.tsx. Draws nothing. */
export function StillPictures() {
	useEffect(holdStill, []);
	return null;
}
