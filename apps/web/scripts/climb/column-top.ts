// The highest point of a triangle over one upright column (an x and z
// rectangle): the triangle is cut to the rectangle (Sutherland and
// Hodgman's clip, y carried along) and the highest corner left is the
// answer. Null when the triangle misses the column.

interface Point {
	x: number;
	y: number;
	z: number;
}

type Corner = [number, number, number];

/** Keeps the part of a polygon where `inside` holds, along one axis. */
function clipAxis(
	polygon: Corner[],
	axis: 0 | 2,
	limit: number,
	keepBelow: boolean
): Corner[] {
	const inside = (p: Corner) =>
		keepBelow ? (p[axis] as number) <= limit : (p[axis] as number) >= limit;
	const out: Corner[] = [];
	for (let i = 0; i < polygon.length; i += 1) {
		const a = polygon[i] as Corner;
		const b = polygon[(i + 1) % polygon.length] as Corner;
		const aIn = inside(a);
		const bIn = inside(b);
		if (aIn) {
			out.push(a);
		}
		if (aIn !== bIn) {
			const k =
				(limit - (a[axis] as number)) /
				((b[axis] as number) - (a[axis] as number));
			out.push([
				a[0] + (b[0] - a[0]) * k,
				a[1] + (b[1] - a[1]) * k,
				a[2] + (b[2] - a[2]) * k,
			]);
		}
	}
	return out;
}

export function topOverColumn(
	a: Point,
	b: Point,
	c: Point,
	min: readonly [number, number],
	max: readonly [number, number]
): number | null {
	let polygon: Corner[] = [a, b, c].map((p) => [p.x, p.y, p.z]);
	polygon = clipAxis(polygon, 0, min[0], false);
	polygon = clipAxis(polygon, 0, max[0], true);
	polygon = clipAxis(polygon, 2, min[1], false);
	polygon = clipAxis(polygon, 2, max[1], true);
	if (polygon.length === 0) {
		return null;
	}
	return Math.max(...polygon.map((p) => p[1]));
}
