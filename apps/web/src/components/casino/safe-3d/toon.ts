/**
 * The cartoon look, in the spirit of TF2's painted style: soft banded light
 * (a lit side, a mid tone and a warm shadow, never black) and a dark warm
 * outline round every part.
 */

import type {
	BufferGeometry,
	ColorRepresentation,
	MeshToonMaterialParameters,
	Object3D,
} from "three";
import {
	BackSide,
	Color,
	DataTexture,
	LinearFilter,
	Mesh,
	MeshToonMaterial,
	RGBAFormat,
	ShaderMaterial,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

let ramp: DataTexture | null = null;

/** Three soft steps of light. Shadows stay at 55% so colour survives. */
function toonRamp(): DataTexture {
	if (ramp) {
		return ramp;
	}
	const steps = [140, 140, 200, 200, 255, 255];
	const data = new Uint8Array(steps.length * 4);
	steps.forEach((v, i) => {
		data.set([v, v, v, 255], i * 4);
	});
	ramp = new DataTexture(data, steps.length, 1, RGBAFormat);
	// Linear filtering between equal pairs gives each band a short soft edge.
	ramp.minFilter = LinearFilter;
	ramp.magFilter = LinearFilter;
	ramp.needsUpdate = true;
	return ramp;
}

export function toon(
	color: ColorRepresentation,
	extra: MeshToonMaterialParameters = {}
): MeshToonMaterial {
	return new MeshToonMaterial({
		color,
		gradientMap: toonRamp(),
		...extra,
	});
}

const OUTLINE_COLOR = new Color("#1d1611");

/** Pushes each vertex out along its normal and draws only back faces: the
 *  classic "inverted hull" outline. */
function outlineMaterial(thickness: number): ShaderMaterial {
	return new ShaderMaterial({
		fragmentShader: `
			uniform vec3 color;
			void main() { gl_FragColor = vec4(color, 1.0); }
		`,
		side: BackSide,
		uniforms: {
			color: { value: OUTLINE_COLOR },
			thickness: { value: thickness },
		},
		vertexShader: `
			uniform float thickness;
			void main() {
				vec3 p = position + normal * thickness;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
			}
		`,
	});
}

/** A copy of the shape with one normal per corner, so the outline stays
 *  closed at hard edges (a cylinder's rim, a box's corner). */
function smoothCopy(geometry: BufferGeometry): BufferGeometry {
	const copy = geometry.clone();
	for (const name of Object.keys(copy.attributes)) {
		if (name !== "position") {
			copy.deleteAttribute(name);
		}
	}
	const merged = mergeVertices(copy, 1e-4);
	copy.dispose();
	merged.computeVertexNormals();
	return merged;
}

/** Outlines every mesh under `root` except those marked `noOutline`. */
export function addOutlines(root: Object3D, thickness = 0.018): void {
	const material = outlineMaterial(thickness);
	const copies = new Map<BufferGeometry, BufferGeometry>();
	const meshes: Mesh[] = [];
	root.traverse((o) => {
		if (o instanceof Mesh && o.userData.noOutline !== true) {
			meshes.push(o);
		}
	});
	for (const mesh of meshes) {
		let hull = copies.get(mesh.geometry);
		if (!hull) {
			hull = smoothCopy(mesh.geometry);
			copies.set(mesh.geometry, hull);
		}
		const line = new Mesh(hull, material);
		line.userData.noOutline = true;
		line.userData.outline = true;
		mesh.add(line);
	}
}
