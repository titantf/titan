// Whether a triangle touches a cube, by the separating axis test (Tomas
// Akenine-Moller's): the three box axes, the triangle's plane, and the nine
// crosses of a box axis with a triangle edge. Touching counts.

interface Point {
	x: number;
	y: number;
	z: number;
}

type Triple = [number, number, number];

/** True when the cube round `centre` with half edge `half` and the
 * triangle have a point in common. */
export function triangleTouchesBox(
	centre: readonly [number, number, number],
	half: number,
	a: Point,
	b: Point,
	c: Point
): boolean {
	const v: Triple[] = [a, b, c].map((p) => [
		p.x - centre[0],
		p.y - centre[1],
		p.z - centre[2],
	]);
	const [v0, v1, v2] = v as [Triple, Triple, Triple];
	for (let axis = 0; axis < 3; axis += 1) {
		const low = Math.min(
			v0[axis] as number,
			v1[axis] as number,
			v2[axis] as number
		);
		const high = Math.max(
			v0[axis] as number,
			v1[axis] as number,
			v2[axis] as number
		);
		if (low > half || high < -half) {
			return false;
		}
	}
	const edges: Triple[] = [
		[v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]],
		[v2[0] - v1[0], v2[1] - v1[1], v2[2] - v1[2]],
		[v0[0] - v2[0], v0[1] - v2[1], v0[2] - v2[2]],
	];
	const [e0, e1] = edges as [Triple, Triple, Triple];
	const normal: Triple = [
		e0[1] * e1[2] - e0[2] * e1[1],
		e0[2] * e1[0] - e0[0] * e1[2],
		e0[0] * e1[1] - e0[1] * e1[0],
	];
	const reach =
		half * (Math.abs(normal[0]) + Math.abs(normal[1]) + Math.abs(normal[2]));
	const offset = normal[0] * v0[0] + normal[1] * v0[1] + normal[2] * v0[2];
	if (Math.abs(offset) > reach) {
		return false;
	}
	for (const edge of edges) {
		for (let axis = 0; axis < 3; axis += 1) {
			// The cross of the box axis `axis` with this edge.
			const u = (axis + 1) % 3;
			const w = (axis + 2) % 3;
			const ax = -(edge[w] as number);
			const aw = edge[u] as number;
			const projected = v.map(
				(p) => ax * (p[u] as number) + aw * (p[w] as number)
			);
			const radius = half * (Math.abs(ax) + Math.abs(aw));
			if (Math.min(...projected) > radius || Math.max(...projected) < -radius) {
				return false;
			}
		}
	}
	return true;
}
