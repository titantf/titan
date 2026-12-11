// How bright the scene's light is, for the painted looks. They cut light
// into tones, so they need to know what "fully lit" means in this shot: the
// light the brightest part of what the camera sees gets. Measured against
// that, a merc in a dim spawn room, or one lit from behind, keeps a lit
// side and a shadow side instead of falling into one flat shadow.

import type * as Three from "three";

/** The light the bright side gets under the studio rig, seen from the
 * front: the level the styles were tuned at. */
export const STUDIO_LEVEL = 1.6;
/** How far a dark or bright room dims or lifts a styled merc. */
const ROOM_RANGE = [0.62, 1.12] as const;
/** How strongly the room's level shows: 0 not at all, 1 fully. */
const ROOM_PULL = 0.35;
/** The share of what the camera sees that counts as its brightest part. */
const BRIGHT_SHARE = 0.05;
/** How many ways a surface can face are measured. */
const FACINGS = 192;

const luma = (c: { b: number; g: number; r: number }) =>
	0.299 * c.r + 0.587 * c.g + 0.114 * c.b;

/** Even directions over the sphere, as x, y, z. */
const SPHERE: readonly (readonly [number, number, number])[] = Array.from(
	{ length: FACINGS },
	(_, n) => {
		const y = 1 - (2 * (n + 0.5)) / FACINGS;
		const ring = Math.sqrt(1 - y * y);
		const turn = n * Math.PI * (3 - Math.sqrt(5));
		return [Math.cos(turn) * ring, y, Math.sin(turn) * ring] as const;
	}
);

/** The flags three sets on its lights; absent on any other object. */
interface LightFlags {
	intensity?: number;
	isAmbientLight?: boolean;
	isDirectionalLight?: boolean;
	isHemisphereLight?: boolean;
	isLight?: boolean;
	isLightProbe?: boolean;
}

/**
 * The light (what a white surface sends back, as the shaders count it) a
 * surface gets by the way it faces: every lamp by how squarely it meets the
 * surface, plus the sky, the light probe and any ambient.
 */
function lightField(
	THREE: typeof Three,
	scene: Three.Object3D
): (normal: Three.Vector3) => number {
	const parts: ((normal: Three.Vector3) => number)[] = [];
	const scratch = new THREE.Vector3();
	for (const node of scene.children) {
		// Duck typed by three's is* flags (not instanceof): the scene may come
		// from another copy of three than the one passed in.
		const light = node as Three.Object3D & LightFlags;
		if (!(light.isLight && (light.intensity ?? 0) > 0)) {
			continue;
		}
		const intensity = light.intensity ?? 0;
		if (light.isDirectionalLight) {
			const lamp = node as Three.DirectionalLight;
			const from = lamp.position.clone().sub(lamp.target.position);
			if (from.lengthSq() > 0) {
				from.normalize();
				const strength = luma(lamp.color) * intensity;
				parts.push((n) => Math.max(0, from.dot(n)) * strength);
			}
		} else if (light.isHemisphereLight) {
			const hemisphere = node as Three.HemisphereLight;
			const sky = luma(hemisphere.color);
			const ground = luma(hemisphere.groundColor);
			parts.push(
				(n) => (ground + (sky - ground) * (0.5 + 0.5 * n.y)) * intensity
			);
		} else if (light.isLightProbe) {
			const probe = node as Three.LightProbe;
			parts.push((n) => {
				probe.sh.getIrradianceAt(n, scratch);
				return (
					Math.max(0, luma({ b: scratch.z, g: scratch.y, r: scratch.x })) *
					intensity
				);
			});
		} else if (light.isAmbientLight) {
			const ambient = node as Three.AmbientLight;
			parts.push(() => luma(ambient.color) * intensity);
		}
	}
	return (normal) => {
		let sum = 0;
		for (const part of parts) {
			sum += part(normal);
		}
		return sum / Math.PI;
	};
}

/** The light on the side of things the camera sees. */
export interface SeenLight {
	/** What its brightest part gets. */
	full: number;
	/** What half of it gets, or more. */
	half: number;
}

/**
 * Measures the scene's light over every way a surface can face the camera,
 * each by how much of the picture it fills; `toCamera` points from the
 * scene at the camera.
 */
export function seenLight(
	THREE: typeof Three,
	scene: Three.Object3D,
	toCamera: Three.Vector3
): SeenLight {
	const lightAt = lightField(THREE, scene);
	const view = toCamera.clone().normalize();
	const normal = new THREE.Vector3();
	const seen: { light: number; share: number }[] = [];
	let total = 0;
	for (const [x, y, z] of SPHERE) {
		const share = normal.set(x, y, z).dot(view);
		if (share > 0) {
			seen.push({ light: lightAt(normal), share });
			total += share;
		}
	}
	seen.sort((a, b) => b.light - a.light);
	/** The light the brightest `share` of the picture gets, or more. */
	const reaching = (share: number) => {
		let filled = 0;
		for (const facing of seen) {
			filled += facing.share;
			if (filled >= share * total) {
				return facing.light;
			}
		}
		return seen.at(-1)?.light ?? 0;
	};
	return { full: reaching(BRIGHT_SHARE), half: reaching(0.5) };
}

/**
 * The light a style counts as full, when it calls `lit` of the full light
 * fully lit: the scene's, or less where that would leave under half of
 * what the camera sees lit (a lamp behind the merc, an even dim room).
 */
export function fullFor(seen: SeenLight, lit: number): number {
	return Math.max(Math.min(seen.full, (seen.half * 0.98) / lit), 1e-3);
}

/** How much of the room's level a styled merc takes on: 1 under studio
 * light, a little under in a dark room, a little over in full sun. */
export function roomGain(level: number): number {
	const pulled = (Math.max(level, 1e-4) / STUDIO_LEVEL) ** ROOM_PULL;
	return Math.min(ROOM_RANGE[1], Math.max(ROOM_RANGE[0], pulled));
}
