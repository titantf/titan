// Shared parts of the text item props (titan#1497): the drawn objects that
// text items (gravestones, death cards, titles, tags, messages, dividers)
// print their words on. The words are placed by the website
// (components/items/text-prop-art.tsx), so every prop has one dark, empty
// face for them, `face` below, turned nearly to the viewer.
import {
	CylinderGeometry,
	ExtrudeGeometry,
	Group,
	Mesh,
	MeshStandardMaterial,
	RepeatWrapping,
	Shape,
	SphereGeometry,
	TorusGeometry,
	Vector2,
} from "three";
import { canvas2d, colorTexture, noise } from "./item-art-stage.js";

/** The dark ground the words are printed on, as the game's HUD panels. */
export const FACE = "#2b2723";

/** Lays a geometry's texture once over its front, by its width and height. */
export function planar(geo) {
	geo.computeBoundingBox();
	const { max, min } = geo.boundingBox;
	const pos = geo.attributes.position;
	const { uv } = geo.attributes;
	for (let i = 0; i < pos.count; i += 1) {
		// The depth shifts the picture a little, so sides are not streaks.
		const z = pos.getZ(i) * 0.6;
		uv.setXY(
			i,
			(pos.getX(i) + z - min.x) / (max.x - min.x),
			(pos.getY(i) + z - min.y) / (max.y - min.y)
		);
	}
	uv.needsUpdate = true;
	return geo;
}

/** An extruded shape with a soft, worn edge, its back on z = 0. */
export function slab(shape, depth, bevel = 0.04) {
	const geo = new ExtrudeGeometry(shape, {
		bevelEnabled: bevel > 0,
		bevelSegments: 4,
		bevelSize: bevel,
		bevelThickness: bevel,
		curveSegments: 40,
		depth: Math.max(0.001, depth - bevel * 2),
		steps: 1,
	});
	geo.translate(0, 0, bevel);
	return planar(geo);
}

/** A rounded rectangle around (cx, cy). */
export function roundedRect(w, h, r, cx = 0, cy = 0, path = new Shape()) {
	const [l, b] = [cx - w / 2, cy - h / 2];
	const [e, t] = [l + w, b + h];
	path.moveTo(l + r, b);
	path.lineTo(e - r, b);
	path.quadraticCurveTo(e, b, e, b + r);
	path.lineTo(e, t - r);
	path.quadraticCurveTo(e, t, e - r, t);
	path.lineTo(l + r, t);
	path.quadraticCurveTo(l, t, l, t - r);
	path.lineTo(l, b + r);
	path.quadraticCurveTo(l, b, l + r, b);
	return path;
}

/** A shape through points, corners cut into short worn chamfers. */
export function polygon(points) {
	return new Shape(points.map(([x, y]) => new Vector2(x, y)));
}

/** Broad, soft brush marks and small wear: TF2's hand-painted textures. */
export function painted(base, seed, { dark = 0.16, light = 0.14, specks = 0 }) {
	const size = 768;
	const [canvas, c] = canvas2d(size, size);
	c.fillStyle = base;
	c.fillRect(0, 0, size, size);
	const rand = noise(seed);
	c.filter = "blur(9px)";
	for (let i = 0; i < 90; i += 1) {
		const lit = rand() > 0.5;
		c.fillStyle = lit
			? `rgba(255, 246, 226, ${light * rand()})`
			: `rgba(24, 16, 12, ${dark * rand()})`;
		c.save();
		c.translate(rand() * size, rand() * size);
		c.rotate((rand() - 0.5) * 0.9);
		c.beginPath();
		c.ellipse(0, 0, 30 + rand() * 130, 10 + rand() * 40, 0, 0, Math.PI * 2);
		c.fill();
		c.restore();
	}
	c.filter = "blur(1px)";
	for (let i = 0; i < specks; i += 1) {
		c.fillStyle =
			rand() > 0.45 ? "rgba(20, 16, 14, 0.3)" : "rgba(255, 250, 236, 0.28)";
		c.beginPath();
		c.ellipse(
			rand() * size,
			rand() * size,
			1 + rand() * 5,
			1 + rand() * 3,
			rand() * 3,
			0,
			7
		);
		c.fill();
	}
	c.filter = "none";
	return [canvas, c, rand];
}

/** A matte painted material. */
export function paint(base, seed, options = {}) {
	const [canvas] = painted(base, seed, options);
	return new MeshStandardMaterial({
		map: colorTexture(canvas),
		metalness: options.metal ?? 0,
		roughness: 0.8,
	});
}

/** Wood with grain along x, in planks when `planks` is set. */
export function wood(base, seed, { planks = 0, upright = false } = {}) {
	const [canvas, c, rand] = painted(base, seed, { dark: 0.2 });
	const size = canvas.width;
	c.lineCap = "round";
	for (let i = 0; i < 70; i += 1) {
		const y = rand() * size;
		const x = rand() * size;
		const long = 80 + rand() * 360;
		c.strokeStyle =
			rand() > 0.35
				? `rgba(38, 20, 8, ${0.12 + rand() * 0.2})`
				: `rgba(255, 224, 170, ${0.08 + rand() * 0.14})`;
		c.lineWidth = 2 + rand() * 6;
		c.beginPath();
		c.moveTo(x, y);
		c.quadraticCurveTo(x + long / 2, y + (rand() - 0.5) * 24, x + long, y);
		c.stroke();
	}
	for (let i = 1; i < planks; i += 1) {
		const y = (i / planks) * size;
		c.fillStyle = "rgba(24, 12, 5, 0.75)";
		c.fillRect(0, y - 5, size, 10);
		c.fillStyle = "rgba(255, 226, 176, 0.3)";
		c.fillRect(0, y + 5, size, 5);
	}
	const map = colorTexture(canvas);
	if (upright) {
		map.center.set(0.5, 0.5);
		map.rotation = Math.PI / 2;
		map.wrapS = RepeatWrapping;
		map.wrapT = RepeatWrapping;
	}
	return new MeshStandardMaterial({ map, metalness: 0, roughness: 0.82 });
}

/**
 * The dark face for the words: `shape` at depth z, a step lighter in the
 * middle, with the shade of its frame along the top edge.
 */
export function wordFace(shape, z, colour = FACE) {
	const [canvas, c] = painted(colour, 11, { dark: 0.12, light: 0.05 });
	const size = canvas.width;
	const shade = c.createLinearGradient(0, 0, 0, size);
	shade.addColorStop(0, "rgba(0, 0, 0, 0.45)");
	shade.addColorStop(0.16, "rgba(0, 0, 0, 0)");
	shade.addColorStop(1, "rgba(255, 236, 204, 0.05)");
	c.fillStyle = shade;
	c.fillRect(0, 0, size, size);
	const mesh = new Mesh(
		slab(shape, 0.02, 0),
		new MeshStandardMaterial({
			map: colorTexture(canvas),
			metalness: 0,
			roughness: 0.95,
		})
	);
	mesh.position.z = z;
	return mesh;
}

/** `outer` with `inner` cut out: a raised frame. */
export function frame(outer, inner, depth, bevel, material) {
	outer.holes.push(inner);
	return new Mesh(slab(outer, depth, bevel), material);
}

/** A ball, for rivets, knobs and nails. */
export function ball(r, material, x, y, z, flat = 1) {
	const mesh = new Mesh(new SphereGeometry(r, 24, 16), material);
	mesh.position.set(x, y, z);
	mesh.scale.z = flat;
	return mesh;
}

const DARK = new MeshStandardMaterial({ color: 0x1b_14_10, roughness: 0.9 });

/** The outline of a skull seen from the front, about 2 units high. */
function skullShape() {
	const s = new Shape();
	s.moveTo(-0.42, -0.98);
	s.quadraticCurveTo(0, -1.08, 0.42, -0.98);
	s.lineTo(0.48, -0.52);
	s.quadraticCurveTo(0.88, -0.42, 0.86, -0.08);
	s.bezierCurveTo(1.12, 0.62, 0.62, 1.02, 0, 1.02);
	s.bezierCurveTo(-0.62, 1.02, -1.12, 0.62, -0.86, -0.08);
	s.quadraticCurveTo(-0.88, -0.42, -0.48, -0.52);
	s.closePath();
	return s;
}

/** A chunky low skull, `r` half its height, facing +Z. */
export function skull(r, material) {
	const g = new Group();
	const geo = new ExtrudeGeometry(skullShape(), {
		bevelEnabled: true,
		bevelSegments: 6,
		bevelSize: 0.16,
		bevelThickness: 0.24,
		curveSegments: 32,
		depth: 0.16,
	});
	g.add(new Mesh(planar(geo), material));
	for (const side of [-1, 1]) {
		const eye = new Mesh(new SphereGeometry(0.31, 28, 20), DARK);
		eye.scale.set(1, 1.08, 0.35);
		eye.position.set(side * 0.42, -0.02, 0.38);
		eye.rotation.z = side * 0.25;
		g.add(eye);
		const tooth = new Mesh(slab(roundedRect(0.05, 0.3, 0.02), 0.06, 0), DARK);
		tooth.position.set(side * 0.18, -0.86, 0.37);
		g.add(tooth);
	}
	const nose = new Mesh(
		slab(
			polygon([
				[-0.13, -0.44],
				[0.13, -0.44],
				[0, -0.18],
			]),
			0.06,
			0
		),
		DARK
	);
	nose.position.z = 0.37;
	const gap = new Mesh(slab(roundedRect(0.05, 0.34, 0.02), 0.06, 0), DARK);
	gap.position.set(0, -0.86, 0.37);
	g.add(nose, gap);
	g.scale.setScalar(r);
	return g;
}

/** A chain of `n` links from (x, y) up to y + long. */
export function chain(material, x, y, long, n, z = 0) {
	const g = new Group();
	const step = long / n;
	for (let i = 0; i < n; i += 1) {
		const link = new Mesh(
			new TorusGeometry(step * 0.42, step * 0.13, 10, 24),
			material
		);
		link.scale.y = 1.45;
		link.rotation.y = i % 2 ? Math.PI / 2.4 : 0.25;
		link.position.set(x, y + step * (i + 0.5), z);
		g.add(link);
	}
	return g;
}

export const RED = "#b8383b";
export const BLU = "#5885a2";
export const CREAM = "#ecdfc4";

export const brass = () =>
	paint("#d9a441", 31, { dark: 0.26, light: 0.3, metal: 0.4 });
export const steel = () =>
	paint("#8d8f92", 32, { dark: 0.28, light: 0.24, metal: 0.4 });

/** A mesh of a slab at (x, y, z). */
export function put(shape, depth, bevel, material, x = 0, y = 0, z = 0) {
	const mesh = new Mesh(slab(shape, depth, bevel), material);
	mesh.position.set(x, y, z);
	return mesh;
}

/** A bar between two points in the picture plane. */
export function rod(r, material, [x1, y1], [x2, y2], z = 0) {
	const mesh = new Mesh(
		new CylinderGeometry(r, r, Math.hypot(x2 - x1, y2 - y1), 20),
		material
	);
	mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, z);
	mesh.rotation.z = Math.atan2(y2 - y1, x2 - x1) - Math.PI / 2;
	return mesh;
}
