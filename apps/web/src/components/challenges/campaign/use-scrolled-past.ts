"use client";

import { type RefObject, useEffect, useState } from "react";

import { BAR_PX } from "./campaign-follow";

/** The element has scrolled away over the top, under the bar's place. */
export function useScrolledPast(ref: RefObject<HTMLElement | null>): boolean {
	const [past, setPast] = useState(false);
	useEffect(() => {
		const element = ref.current;
		if (!element || typeof IntersectionObserver === "undefined") {
			return;
		}
		// All that is lower counts as on screen, so a jump past it is seen too.
		// A busy page hands over several changes at once: the last one is now.
		const seen = new IntersectionObserver(
			(entries) => setPast(entries.at(-1)?.isIntersecting === false),
			{ rootMargin: `-${BAR_PX}px 0px 1000000px 0px` }
		);
		seen.observe(element);
		return () => seen.disconnect();
	}, [ref]);
	return past;
}
