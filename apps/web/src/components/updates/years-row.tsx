"use client";

import { type ReactNode, useEffect, useRef } from "react";

/**
 * The row of year chips on a phone. It scrolls sideways, so the chosen year
 * is brought to the middle of the row (never left off screen).
 */
export function YearsRow({
	children,
	current,
}: {
	children: ReactNode;
	/** The chosen year, so the row moves again when it changes. */
	current: number | null;
}) {
	const ref = useRef<HTMLUListElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `current` is the trigger; the chip is read from the row
	useEffect(() => {
		const row = ref.current;
		const on = row?.querySelector<HTMLElement>('[aria-current="page"]');
		if (!(row && on)) {
			return;
		}
		const left =
			row.scrollLeft +
			on.getBoundingClientRect().left -
			row.getBoundingClientRect().left;
		row.scrollTo({ left: left - (row.clientWidth - on.offsetWidth) / 2 });
	}, [current]);
	return (
		<ul className="upd-years-row" ref={ref}>
			{children}
		</ul>
	);
}
