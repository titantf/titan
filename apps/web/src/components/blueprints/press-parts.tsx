/**
 * Drawing parts of the crafting press (crafting-press.tsx), in SVG user
 * units. The press is drawn front on with a short oblique depth: each box
 * shows its front, its top and its right side, so the light comes from
 * above in both themes (blueprints-press.css sets the four tones).
 */

/** A box seen from the front, with its top and right faces. */
export function Box({
	x,
	y,
	w,
	h,
	dx = 8,
	dy = 5,
}: {
	x: number;
	y: number;
	w: number;
	h: number;
	/** How far the back edge sits right of the front edge. */
	dx?: number;
	/** How far the back edge sits above the front edge. */
	dy?: number;
}) {
	const r = x + w;
	const top = `${x},${y} ${r},${y} ${r + dx},${y - dy} ${x + dx},${y - dy}`;
	const side = `${r},${y} ${r + dx},${y - dy} ${r + dx},${y + h - dy} ${r},${y + h}`;
	return (
		<>
			<polygon className="pf-top" points={top} />
			<rect className="pf-front" height={h} rx={1.5} width={w} x={x} y={y} />
			<polygon className="pf-side" points={side} />
		</>
	);
}

/**
 * A label on a part: a dot on the part, a line up to the label, and the
 * label in two lines, a name and a short note. `x` moves the label off the
 * line's axis when it would run into a neighbour.
 */
export function Leader({
	from,
	to,
	title,
	note,
	x,
}: {
	/** The point on the part. */
	from: readonly [number, number];
	/** Where the line ends, under the label. */
	to: readonly [number, number];
	title: string;
	note: string;
	x?: number;
}) {
	const cx = x ?? to[0];
	return (
		<g className="pf-lead">
			<line x1={from[0]} x2={to[0]} y1={from[1]} y2={to[1]} />
			<circle cx={from[0]} cy={from[1]} r={2} />
			<text className="pf-title" textAnchor="middle" x={cx} y={to[1] - 16}>
				{title}
			</text>
			<text className="pf-note" textAnchor="middle" x={cx} y={to[1] - 4}>
				{note}
			</text>
		</g>
	);
}
