"use client";

import { useEffect, useState } from "react";

/** True from the first scroll of the page on. */
export function useScrolled(): boolean {
	const [scrolled, setScrolled] = useState(false);
	useEffect(() => {
		const onScroll = () => setScrolled(true);
		window.addEventListener("scroll", onScroll, { once: true, passive: true });
		return () => window.removeEventListener("scroll", onScroll);
	}, []);
	return scrolled;
}
