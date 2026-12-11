"use client";

import { useState } from "react";

/**
 * The lifted pill behind the chosen option of a row of equal-width options
 * (a `relative` track with `p-1`). When the choice moves, the leading edge
 * leaps ahead and the trailing edge follows a beat later with a little
 * overshoot, so the pill stretches like rubber and snaps back. Styles:
 * `.rubber-thumb` in index.css. The quiet look hides it.
 */
export function RubberThumb({
	index,
	count,
}: {
	index: number;
	count: number;
}) {
	const [seen, setSeen] = useState({ dir: "", index });
	let { dir } = seen;
	if (seen.index !== index) {
		dir = index > seen.index ? "right" : "left";
		setSeen({ dir, index });
	}
	return (
		<span
			aria-hidden="true"
			className="rubber-thumb"
			data-dir={dir || undefined}
			style={{
				left: `calc(0.25rem + (100% - 0.5rem) * ${index / count})`,
				right: `calc(0.25rem + (100% - 0.5rem) * ${(count - 1 - index) / count})`,
			}}
		/>
	);
}
