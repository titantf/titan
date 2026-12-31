// The parts of the music item pictures (titan#5173): TF2's own Shred Alert
// guitar in any paint, TF2 items as props beside it, and the guitar pick that
// carries a track's number. All models as titan.tf serves them
// (tools/tf-assets).
import {
	Box3,
	ExtrudeGeometry,
	Group,
	Mesh,
	MeshStandardMaterial,
	PlaneGeometry,
	Shape,
	Vector3,
} from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { frozen, loadModel } from "./cash-piles-scene.js";
import { canvas2d, colorTexture } from "./item-art-stage.js";

const clamp = (v) => Math.min(1, Math.max(0, v));
const INK = "#2a241e";
const PAPER = "#fbf6ea";

/** The three channels of "#rrggbb", each 0 to 255. */
export const rgb = (hex) =>
	[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

const inkOn = (hex) => {
	const [r, g, b] = rgb(hex);
	return 0.299 * r + 0.587 * g + 0.114 * b > 135 ? INK : PAPER;
};

/** Plain meshes centred on the origin, `size` along their longest side. */
export function sized(group, size) {
	const box = new Box3();
	for (const { geometry } of group.children) {
		geometry.computeBoundingBox();
		box.union(geometry.boundingBox);
	}
	const span = box.getSize(new Vector3());
	const centre = box.getCenter(new Vector3());
	const scale = size / Math.max(span.x, span.y, span.z);
	for (const { geometry } of group.children) {
		geometry.translate(-centre.x, -centre.y, -centre.z);
		geometry.scale(scale, scale, scale);
		geometry.computeBoundingBox();
		geometry.computeBoundingSphere();
	}
	return group;
}

/** Where `share` of the group's height is, from its foot (0) to its top (1). */
function heightAt(group, share) {
	const box = new Box3().setFromObject(group, true);
	return box.min.y + (box.max.y - box.min.y) * share;
}

/** Leaves the triangles of `group` whose centre passes `keep`. */
function cut(group, keep) {
	for (const mesh of group.children) {
		const loose = mesh.geometry.index
			? mesh.geometry.toNonIndexed()
			: mesh.geometry;
		const at = loose.getAttribute("position");
		const v = new Vector3();
		const sum = new Vector3();
		const index = [];
		for (let i = 0; i < at.count; i += 3) {
			sum.set(0, 0, 0);
			for (let k = 0; k < 3; k += 1) {
				sum.add(v.fromBufferAttribute(at, i + k));
			}
			if (keep(sum.divideScalar(3))) {
				index.push(i, i + 1, i + 2);
			}
		}
		loose.setIndex(index);
		mesh.geometry = loose.toNonIndexed();
	}
	return group;
}

/** A file of titan.tf's TF2 assets: "classes/spy", "anims/spy/disco_fever". */
export const loadAsset = (path) =>
	new GLTFLoader()
		.setMeshoptDecoder(MeshoptDecoder)
		.loadAsync(`/remote/titan.tf/assets/tf/${path}.glb`);

/**
 * A TF2 item's material as the game draws it: solid, and `paint` (or its own
 * tint) laid over its picture where the picture's alpha says so.
 */
export function painted(material, paint) {
	const { rn_alpha: alpha, rn_mask: mask, rn_tint: own } = material.userData;
	if (alpha === "blend") {
		return material;
	}
	const solid = material.clone();
	// The loader turns this off for a picture with alpha.
	solid.depthWrite = true;
	solid.transparent = false;
	solid.color.set(paint && mask ? paint : (own ?? "#ffffff"));
	if (mask) {
		solid.onBeforeCompile = (shader) => {
			shader.fragmentShader = shader.fragmentShader.replace(
				"#include <map_fragment>",
				`vec4 texel = texture2D(map, vMapUv);
				diffuseColor = vec4(texel.rgb * mix(vec3(1.0), diffuse, texel.a), 1.0);`
			);
		};
		solid.customProgramCacheKey = () => "music-prop-paint";
	}
	return solid;
}

/**
 * The item at `path` as plain meshes, where `wearer` (a class) wears it, in
 * `paint` or its own colour.
 */
export async function worn(path, wearer, paint) {
	const scene = await loadModel(path);
	scene.updateMatrixWorld(true);
	wearer.updateMatrixWorld(true);
	scene.traverse((part) => {
		const bone = part.isBone && wearer.getObjectByName(part.name);
		if (bone) {
			part.matrixWorldAutoUpdate = false;
			part.matrixWorld.copy(bone.matrixWorld);
		}
	});
	const group = frozen(scene);
	for (const mesh of group.children) {
		mesh.material = painted(mesh.material, paint);
	}
	return group;
}

/**
 * A TF2 item as a prop, upright and facing the front as its class (`by`)
 * wears it, `size` along its longest side. `half` keeps one of a pair (one
 * shoe, one ball), `above` only what is higher than that share of its height
 * (the hat without the scarf); `paint` colours it.
 */
export async function prop(path, { above = 0, by, half = false, paint, size }) {
	const { scene } = await loadAsset(`classes/${by}`);
	const group = await worn(path, scene, paint);
	const foot = heightAt(group, above);
	return sized(
		half || above
			? cut(group, (at) => at.y >= foot && !(half && at.x <= 0))
			: group,
		size
	);
}

/** `material` with every pixel of its picture changed by `paint(px, i, u, v)`. */
export function repaint(material, paint) {
	const { image } = material.map;
	const [canvas, ctx] = canvas2d(image.width, image.height);
	ctx.drawImage(image, 0, 0);
	const picture = ctx.getImageData(0, 0, canvas.width, canvas.height);
	const px = picture.data;
	for (let i = 0; i < px.length; i += 4) {
		const x = (i / 4) % canvas.width;
		const y = Math.floor(i / 4 / canvas.width);
		paint(px, i, x / canvas.width, y / canvas.height);
	}
	ctx.putImageData(picture, 0, 0);
	const map = colorTexture(canvas);
	map.flipY = false;
	map.wrapS = material.map.wrapS;
	map.wrapT = material.map.wrapT;
	const copy = material.clone();
	copy.map = map;
	return copy;
}

/** Moves pixel i towards `to` by `amount` (0 to 1). */
export function mix(px, i, to, amount) {
	for (let k = 0; k < 3; k += 1) {
		px[i + k] += (Math.min(255, to[k]) - px[i + k]) * amount;
	}
}

/**
 * The guitar's own paint job: a near black body with red flames. The body
 * takes `body` with its painted wear, the flames `flame`; the wood, the frets
 * and the metal stay (they are left of 0.2 and below 0.86 in its picture).
 */
const guitarPaint = (body, flame) => (px, i, u, v) => {
	const [r, g, b] = px.subarray(i, i + 3);
	if (u < 0.2 || v > 0.86) {
		return;
	}
	const light = (r + g + b) / 765;
	const isFlame =
		clamp((0.42 - Math.max(g, b) / (r + 1)) / 0.2) * clamp((r - 60) / 60);
	const isBody = clamp((0.27 - light) / 0.07) * clamp((light - 0.045) / 0.035);
	const wear = Math.min(1.5, Math.max(0.6, light / 0.13));
	if (isFlame > 0) {
		mix(px, i, flame, isFlame);
	} else {
		mix(
			px,
			i,
			body.map((c) => c * wear),
			isBody
		);
	}
};

/**
 * The Shred Alert guitar (the prop of item 1015), 1 long, upright and facing
 * the front. Without `body` it keeps the paint it has in the game.
 */
export async function guitar({ body, flame } = {}) {
	const group = frozen(await loadModel("taunts/1015/heavy"));
	for (const mesh of group.children) {
		mesh.geometry.rotateX(Math.PI);
		if (body && !mesh.material.name.endsWith("strings")) {
			mesh.material = repaint(
				mesh.material,
				guitarPaint(rgb(body), rgb(flame))
			);
		}
	}
	return sized(group, 1);
}

/** A guitar pick's outline, about 1 wide and 1.1 high. */
function pickShape() {
	const s = new Shape();
	s.moveTo(0, -0.58);
	s.bezierCurveTo(0.13, -0.58, 0.2, -0.46, 0.3, -0.27);
	s.bezierCurveTo(0.42, -0.04, 0.52, 0.12, 0.52, 0.27);
	s.bezierCurveTo(0.52, 0.47, 0.28, 0.54, 0, 0.54);
	s.bezierCurveTo(-0.28, 0.54, -0.52, 0.47, -0.52, 0.27);
	s.bezierCurveTo(-0.52, 0.12, -0.42, -0.04, -0.3, -0.27);
	s.bezierCurveTo(-0.2, -0.46, -0.13, -0.58, 0, -0.58);
	return s;
}

/** A thick guitar pick in `color` with `text` printed on it. */
export function pick(text, color, font) {
	const group = new Group();
	const depth = 0.07;
	const bevel = 0.03;
	const body = new Mesh(
		new ExtrudeGeometry(pickShape(), {
			bevelEnabled: true,
			bevelSegments: 6,
			bevelSize: bevel,
			bevelThickness: bevel,
			curveSegments: 40,
			depth,
		}),
		new MeshStandardMaterial({ color, roughness: 0.6 })
	);
	const [canvas, c] = canvas2d(1024, 1024);
	c.fillStyle = inkOn(color);
	c.textAlign = "center";
	c.textBaseline = "alphabetic";
	c.font = `640px ${font}`;
	const wide = c.measureText(text);
	const size = 640 * Math.min(1, 720 / wide.width);
	c.font = `${size}px ${font}`;
	const { actualBoundingBoxAscent: up } = c.measureText(text);
	c.fillText(text, 512, 512 + up / 2);
	const face = new Mesh(
		new PlaneGeometry(1, 1),
		new MeshStandardMaterial({
			map: colorTexture(canvas),
			polygonOffset: true,
			polygonOffsetFactor: -2,
			roughness: 0.7,
			transparent: true,
		})
	);
	face.position.set(0, 0.13, depth + bevel + 0.004);
	group.add(body, face);
	return group;
}
