// TF2's own light on a map, so a room is as bright or as dark as it is in
// the game instead of every surface taking the stage's sun. Brushes and
// displacements carry a second UV set into the map's lightmap atlas
// (tools/tf-assets lightmap_atlas.py) and draw texture times lightmap,
// unlit. Props draw texture times the light of the probes round them
// (map-probes.ts): the ambient cube by their normal, as TF2 lights a static
// prop, plus the sun where it reaches them. An instanced prop takes the
// probes at each copy's middle; a plain mesh takes them at each vertex, as
// TF2 bakes a static prop's light per vertex, because the converter joins
// every copy of a prop with one material into one mesh that can span the
// map (2Fort's two intel desks are one mesh). Neither takes the stage's
// lamps; the mercs do (lighting.ts, the "map" mood). Light is linear with
// 1 a surface shown as its own texture, as TF2 draws it: its "overbright"
// only undoes how its lightmap textures are stored, it adds no gain.

import type * as Three from "three";
import { runInSlices } from "./idle";
import type { StageKit } from "./kit";
import type { MapProbes, ProbeLight, Vec3 } from "./map-probes";
import { cubeLight, probeAt } from "./map-probes";
import { eachMesh } from "./tree";

/** lightmap_atlas.py's SCALE: a texel is sRGB(light / ATLAS_SCALE). */
const ATLAS_SCALE = 4;
/** Floats per prop instance: six cube colours, the sun, one spare. */
const STRIDE = 20;
/** A prop with no probe near: a dim grey room. */
const NO_PROBE: readonly number[] = new Array(18).fill(0.2);
/** How far out of its surface a vertex looks up its light, in metres, so
 * the probes behind a wall count less than the ones in front. */
const VERTEX_LIFT = 0.1;
/** Vertices this close (metres) share one probe lookup. */
const VERTEX_CELL = 0.25;
/** Vertices one job bakes, so a slice of idle time is never overrun. */
const VERTEX_JOB = 500;

/** How the props' shader reads its light (all props share these). */
interface PropUniforms {
	mlSun: { value: Three.Vector3 };
	mlSunDir: { value: Three.Vector3 };
	mlToMap: { value: Three.Matrix3 };
	[name: string]: { value: unknown };
}

const PROP_VERTEX_HEAD = `attribute vec4 mlA;
attribute vec4 mlB;
attribute vec4 mlC;
attribute vec4 mlD;
attribute vec4 mlE;
uniform mat3 mlToMap;
uniform vec3 mlSun;
uniform vec3 mlSunDir;
varying vec3 vMapLight;
`;

const PROP_VERTEX_LIGHT = `#include <fog_vertex>
	vec3 mlNormal = normal;
	#ifdef USE_INSTANCING
		mlNormal = mat3( instanceMatrix ) * mlNormal;
	#endif
	mlNormal = normalize( mlToMap * ( mat3( modelMatrix ) * mlNormal ) );
	vec3 mlSq = mlNormal * mlNormal;
	vec3 mlX = mlNormal.x >= 0.0 ? mlA.xyz : vec3( mlA.w, mlB.xy );
	vec3 mlY = mlNormal.y >= 0.0 ? vec3( mlB.zw, mlC.x ) : mlC.yzw;
	vec3 mlZ = mlNormal.z >= 0.0 ? mlD.xyz : vec3( mlD.w, mlE.xy );
	vec3 mlLight = mlSq.x * mlX + mlSq.y * mlY + mlSq.z * mlZ;
	mlLight += mlE.z * mlSun * max( dot( mlNormal, -mlSunDir ), 0.0 );
	vMapLight = mlLight;`;

/** A plain mesh's light, baked per vertex (vertexLight). */
const VERTEX_HEAD = `attribute vec3 mlV;
varying vec3 vMapLight;
`;
const VERTEX_LIGHT = `#include <fog_vertex>
	vMapLight = mlV;`;

/** How a prop's shader gets its light: per copy or per vertex. */
const PROP_SHADERS = {
	copy: { body: PROP_VERTEX_LIGHT, head: PROP_VERTEX_HEAD, key: "tf-map-prop" },
	vertex: { body: VERTEX_LIGHT, head: VERTEX_HEAD, key: "tf-map-prop-vertex" },
} as const;
type PropShader = keyof typeof PROP_SHADERS;

function isInstanced(mesh: Three.Mesh): mesh is Three.InstancedMesh {
	return (mesh as Partial<Three.InstancedMesh>).isInstancedMesh === true;
}

/** The probes' light on a surface facing `normal` (unit, map space): the
 * ambient cube by the normal plus the sun where it reaches. */
export function surfaceLight(
	probes: MapProbes,
	light: ProbeLight | null,
	normal: Vec3
): Vec3 {
	const [r, g, b] = cubeLight(light?.cube ?? NO_PROBE, normal);
	const [dx, dy, dz] = probes.sun.direction;
	const length = Math.hypot(dx, dy, dz) || 1;
	const facing = Math.max(
		0,
		-(normal[0] * dx + normal[1] * dy + normal[2] * dz) / length
	);
	const sun = (light?.sunlit ?? 0) * facing;
	const [sr, sg, sb] = probes.sun.intensity;
	return [r + sr * sun, g + sg * sun, b + sb * sun];
}

export interface MapLighting {
	dispose: () => void;
	/** Call when the map has moved or turned on the stage. */
	follow: () => void;
}

/** Swaps the map's materials for TF2-lit ones at once and gives the jobs
 * that bake the props' light (the slow part), in order. */
function planMapLight(
	kit: StageKit,
	root: Three.Object3D,
	atlas: Three.Texture | null,
	probes: MapProbes | null
): { jobs: (() => void)[]; lighting: MapLighting } {
	const { THREE } = kit;
	const made: Three.Material[] = [];
	const uniforms: PropUniforms = {
		mlSun: {
			value: new THREE.Vector3(...(probes?.sun.intensity ?? [0, 0, 0])),
		},
		mlSunDir: {
			value: new THREE.Vector3(
				...(probes?.sun.direction ?? [0, -1, 0])
			).normalize(),
		},
		mlToMap: { value: new THREE.Matrix3() },
	};

	function basicTwin(source: Three.Material): Three.MeshBasicMaterial {
		const from = source as Three.MeshStandardMaterial;
		const twin = new THREE.MeshBasicMaterial({
			alphaTest: from.alphaTest,
			color: from.color ? from.color.clone() : new THREE.Color(1, 1, 1),
			depthWrite: from.depthWrite,
			map: from.map ?? null,
			name: from.name,
			opacity: from.opacity,
			side: from.side,
			transparent: from.transparent,
			vertexColors: from.vertexColors,
		});
		twin.userData = { ...from.userData };
		made.push(twin);
		return twin;
	}

	const lit = new Map<Three.Material, Three.Material>();
	function litTwin(source: Three.Material): Three.Material {
		const found = lit.get(source);
		if (found) {
			return found;
		}
		const twin = basicTwin(source);
		twin.lightMap = atlas;
		// three's basic material divides a lightmap by pi.
		twin.lightMapIntensity = Math.PI * ATLAS_SCALE;
		lit.set(source, twin);
		return twin;
	}

	const props = new Map<string, Three.Material>();
	function propTwin(source: Three.Material, kind: PropShader): Three.Material {
		const found = props.get(`${kind}:${source.uuid}`);
		if (found) {
			return found;
		}
		const { body, head, key } = PROP_SHADERS[kind];
		const twin = basicTwin(source);
		twin.onBeforeCompile = (shader) => {
			Object.assign(shader.uniforms, uniforms);
			shader.vertexShader =
				head + shader.vertexShader.replace("#include <fog_vertex>", body);
			shader.fragmentShader = `varying vec3 vMapLight;\n${shader.fragmentShader.replace(
				"#include <color_fragment>",
				"#include <color_fragment>\n\tdiffuseColor.rgb *= vMapLight;"
			)}`;
		};
		twin.customProgramCacheKey = () => key;
		props.set(`${kind}:${source.uuid}`, twin);
		return twin;
	}

	const seen = new Set<Three.BufferGeometry>();
	/** The mesh's own geometry: a shared one is copied (attributes shared),
	 * so each mesh can carry its own instance light. */
	function ownGeometry(mesh: Three.Mesh): Three.BufferGeometry {
		const { geometry } = mesh;
		if (!seen.has(geometry)) {
			seen.add(geometry);
			return geometry;
		}
		const copy = new THREE.BufferGeometry();
		copy.setIndex(geometry.index);
		for (const [name, attribute] of Object.entries(geometry.attributes)) {
			copy.setAttribute(name, attribute);
		}
		for (const group of geometry.groups) {
			copy.addGroup(group.start, group.count, group.materialIndex);
		}
		mesh.geometry = copy;
		seen.add(copy);
		return copy;
	}

	/** Probe lookups by VERTEX_CELL, shared by every plain mesh. */
	const looked = new Map<string, ProbeLight | null>();
	function lightNear(at: Three.Vector3): ProbeLight | null {
		const key = `${Math.round(at.x / VERTEX_CELL)},${Math.round(at.y / VERTEX_CELL)},${Math.round(at.z / VERTEX_CELL)}`;
		if (!looked.has(key)) {
			looked.set(key, probes ? probeAt(probes, [at.x, at.y, at.z]) : null);
		}
		return looked.get(key) ?? null;
	}

	/** The jobs that bake each vertex's light (map space) into the mesh's
	 * mlV, VERTEX_JOB vertices a job. */
	function vertexLight(
		mesh: Three.Mesh,
		toRoot: Three.Matrix4
	): (() => void)[] {
		const lookup = probes;
		if (!lookup) {
			return [];
		}
		const geometry = ownGeometry(mesh);
		const { count } = geometry.getAttribute("position");
		const data = new Float32Array(count * 3);
		const toMapNormal = new THREE.Matrix3().getNormalMatrix(toRoot);
		const at = new THREE.Vector3();
		const facing = new THREE.Vector3();
		const bake = (from: number, to: number) => {
			const position = geometry.getAttribute("position");
			const normals = geometry.getAttribute("normal");
			for (let n = from; n < to; n += 1) {
				facing.fromBufferAttribute(normals, n).applyMatrix3(toMapNormal);
				if (facing.lengthSq() < 1e-12) {
					facing.set(0, 1, 0);
				}
				facing.normalize();
				at.fromBufferAttribute(position, n)
					.applyMatrix4(toRoot)
					.addScaledVector(facing, VERTEX_LIFT);
				data.set(
					surfaceLight(lookup, lightNear(at), [facing.x, facing.y, facing.z]),
					n * 3
				);
			}
		};
		const jobs: (() => void)[] = [
			() => {
				if (!geometry.getAttribute("normal")) {
					geometry.computeVertexNormals();
				}
			},
		];
		for (let from = 0; from < count; from += VERTEX_JOB) {
			jobs.push(() => bake(from, Math.min(count, from + VERTEX_JOB)));
		}
		jobs.push(() => {
			geometry.setAttribute("mlV", new THREE.BufferAttribute(data, 3));
		});
		return jobs;
	}

	function propLight(mesh: Three.InstancedMesh, toRoot: Three.Matrix4) {
		const geometry = ownGeometry(mesh);
		geometry.computeBoundingBox();
		const centre = (geometry.boundingBox ?? new THREE.Box3()).getCenter(
			new THREE.Vector3()
		);
		const data = new Float32Array(mesh.count * STRIDE);
		const instance = new THREE.Matrix4();
		const at = new THREE.Vector3();
		for (let n = 0; n < mesh.count; n += 1) {
			mesh.getMatrixAt(n, instance);
			at.copy(centre).applyMatrix4(instance).applyMatrix4(toRoot);
			const light = probes ? probeAt(probes, [at.x, at.y, at.z] as Vec3) : null;
			data.set(light?.cube ?? NO_PROBE, n * STRIDE);
			data[n * STRIDE + 18] = light?.sunlit ?? 0;
		}
		const buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1);
		["mlA", "mlB", "mlC", "mlD", "mlE"].forEach((name, k) => {
			geometry.setAttribute(
				name,
				new THREE.InterleavedBufferAttribute(buffer, 4, k * 4)
			);
		});
	}

	root.updateMatrixWorld(true);
	const fromRoot = root.matrixWorld.clone().invert();
	const meshes: Three.Mesh[] = [];
	eachMesh(root, (mesh) => {
		meshes.push(mesh);
	});
	const jobs: (() => void)[] = [];
	for (const found of meshes) {
		const swap = (pick: (material: Three.Material) => Three.Material) => {
			found.material = Array.isArray(found.material)
				? found.material.map(pick)
				: pick(found.material);
		};
		if (found.geometry.getAttribute("uv1")) {
			if (atlas) {
				swap(litTwin);
			}
			continue;
		}
		if (!probes) {
			continue;
		}
		const toRoot = fromRoot.clone().multiply(found.matrixWorld);
		if (isInstanced(found)) {
			swap((material) => propTwin(material, "copy"));
			jobs.push(() => propLight(found, toRoot));
		} else {
			swap((material) => propTwin(material, "vertex"));
			jobs.push(...vertexLight(found, toRoot));
		}
	}

	function follow() {
		root.updateMatrixWorld(true);
		uniforms.mlToMap.value.setFromMatrix4(root.matrixWorld).invert();
	}
	follow();

	return {
		jobs,
		lighting: {
			dispose() {
				for (const material of made) {
					material.dispose();
				}
				atlas?.dispose();
			},
			follow,
		},
	};
}

/**
 * Draws the map under `root` (the GLB's scene) in TF2's light. With no
 * atlas, brushes keep their own materials; with no probes, props do.
 */
export function lightMap(
	kit: StageKit,
	root: Three.Object3D,
	atlas: Three.Texture | null,
	probes: MapProbes | null
): MapLighting {
	const { jobs, lighting } = planMapLight(kit, root, atlas, probes);
	for (const job of jobs) {
		job();
	}
	return lighting;
}

/** lightMap a slice at a time in idle time (idle.ts), for a map stood up
 * while another plays: the props' light is baked without holding a frame
 * up. Resolves once every prop is lit. */
export async function lightMapInSlices(
	kit: StageKit,
	root: Three.Object3D,
	atlas: Three.Texture | null,
	probes: MapProbes | null
): Promise<MapLighting> {
	const { jobs, lighting } = planMapLight(kit, root, atlas, probes);
	await runInSlices(jobs);
	return lighting;
}
