"use client";

import { type RefObject, useEffect, useRef, useState } from "react";

/*
 * One observer for every element watched, however long the list is. Its root
 * is the window; an element scrolled out of a box inside it is off screen too.
 */
const watched = new Map<Element, (onScreen: boolean) => void>();
let observer: IntersectionObserver | null = null;

function shared(): IntersectionObserver {
	observer ??= new IntersectionObserver((entries) => {
		for (const entry of entries) {
			watched.get(entry.target)?.(entry.isIntersecting);
		}
	});
	return observer;
}

/**
 * Whether the element that `ref` is on is on screen now. Nothing is watched
 * while `watch` is false; a browser that cannot tell counts as on screen.
 */
export function useOnScreen<T extends Element>(
	watch = true
): { onScreen: boolean; ref: RefObject<T | null> } {
	const ref = useRef<T>(null);
	const [onScreen, setOnScreen] = useState(false);
	useEffect(() => {
		const node = ref.current;
		// biome-ignore lint/suspicious/noUnnecessaryConditions: React fills the ref before effects run, null is only its first value
		if (!(node && watch)) {
			return;
		}
		if (typeof IntersectionObserver === "undefined") {
			setOnScreen(true);
			return;
		}
		watched.set(node, setOnScreen);
		shared().observe(node);
		return () => {
			watched.delete(node);
			shared().unobserve(node);
		};
	}, [watch]);
	return { onScreen, ref };
}
