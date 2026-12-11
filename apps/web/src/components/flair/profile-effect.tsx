"use client";

import { useEffect, useRef, useState } from "react";

import { EffectArt } from "./art";

/**
 * A profile effect over the header. It plays only while the header is on
 * screen (IntersectionObserver); scrolled away, its particles are paused.
 */
export function ProfileEffect({ id }: { id: string }) {
	const ref = useRef<HTMLSpanElement>(null);
	const [onScreen, setOnScreen] = useState(false);
	useEffect(() => {
		const node = ref.current;
		if (!node || typeof IntersectionObserver === "undefined") {
			setOnScreen(true);
			return;
		}
		const observer = new IntersectionObserver(([entry]) => {
			setOnScreen(Boolean(entry?.isIntersecting));
		});
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	return (
		<span className="pointer-events-none absolute inset-0" ref={ref}>
			<EffectArt id={id} onScreen={onScreen} />
		</span>
	);
}
