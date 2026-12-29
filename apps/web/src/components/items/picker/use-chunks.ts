"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/** Tiles drawn at first and added each time the end of the list comes near. */
const CHUNK = 60;

/**
 * How many of `total` tiles to draw: CHUNK more each time `end`, a last element
 * that is there while `more` is left, comes near. At least `least` of them, for
 * a list that opens at a tile further down.
 */
export function useGrowingCount<E extends HTMLElement>(
	total: number,
	least = 0
) {
	const [count, setCount] = useState(CHUNK);
	const end = useRef<E>(null);
	const drawn = Math.max(count, least);
	const more = drawn < total;
	// A fresh observer after each chunk reports at once when the end is
	// still near (a tall screen), so the list keeps filling.
	useEffect(() => {
		const node = end.current;
		if (!(node && more)) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					setCount(drawn + CHUNK);
				}
			},
			{ rootMargin: "600px 0px" }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [more, drawn]);
	return { drawn, end, more, setCount };
}

/**
 * A long list drawn CHUNK at a time: `shown` of it now, and `end` for a last
 * element that is there while `more` is left.
 */
export function useChunks<E extends HTMLElement, T extends { id: string }>(
	items: readonly T[]
) {
	const { drawn, end, more, setCount } = useGrowingCount<E>(items.length);
	// A new search or filter starts from the top again. Picking a tile
	// rebuilds the list with the same items, so that keeps the place.
	const listKey = useMemo(
		() => items.map((item) => item.id).join("\n"),
		[items]
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: reset on a new list
	useEffect(() => setCount(CHUNK), [listKey]);
	return { end, more, shown: items.slice(0, drawn) };
}
