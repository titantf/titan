// The stage's light: TF2's look in four moods (Studio, 2Fort noon, Dusk and
// Spotlight). Every mood is the same rig, a warm key, a front fill so the
// face and the gun read, warm bounce from the floor, and rims on both sides
// that cut the silhouette out of the background; only colours and strengths
// change. Studio is the site's own light, and scenes with a renderer of
// their own take theirs from it too: badges, medals and trophies through
// lightMetal, Titan Farm its fill and rim colours. A faint room reflection
// keeps painted metal (guns, buckles) from going black, as TF2's own
// cubemaps do. Designer's screens (feat/design-screens) pick these by the
// same ids.
// "map" is the light of the TF2 map the scene stands in. With TF2's own
// light (map-probes.ts) it is the game's: the ambient cube where the mercs
// stand (spots and lamps folded in) as a light probe, the sun as the key
// lamp only where it reaches them, the rims dimmed with the room, and the
// camera's exposure opened up in a dark room as TF2's auto exposure does,
// so a spawn room is a spawn room and not the yard at noon. In the shade of
// a night map that still leaves a merc a silhouette, so under MERC_FLOOR the
// mercs' own light (the probe and the rims) is lifted to it; the map keeps
// its light. A map without TF2's light gets its sun as the key lamp and its
// ambient as the sky, on 2Fort noon's rig; without a map it is 2Fort noon.

import type * as Three from "three";

import type { StageKit } from "./kit";
import { surfaceLight } from "./materials";

export const LIGHT_IDS = ["studio", "noon", "dusk", "spot", "map"] as const;

export type LightId = (typeof LIGHT_IDS)[number];

/** A light by colour 0xRRGGBB and strength. */
type Lamp = readonly [color: number, strength: number];

export interface LightPreset {
	exposure: number;
	fill: Lamp;
	/** The floor's colour the hemisphere bounces up. */
	ground: number;
	key: Lamp;
	name: string;
	rim: Lamp;
	rimCool: Lamp;
	sky: Lamp;
}

const NOON: LightPreset = {
	exposure: 1.25,
	fill: [0xe8_f2_ff, 1.1],
	ground: 0x8a_70_56,
	key: [0xff_f4_dc, 3.2],
	name: "2Fort noon",
	rim: [0xff_ff_ff, 2.6],
	rimCool: [0xcf_e4_ff, 1.8],
	sky: [0xdc_ec_ff, 2.2],
};

export const LIGHTS: Readonly<Record<LightId, LightPreset>> = {
	dusk: {
		exposure: 1.1,
		fill: [0xff_b0_80, 0.5],
		ground: 0x4a_2c_28,
		key: [0xff_9a_4a, 2.8],
		name: "Dusk",
		rim: [0xff_c8_8a, 3.2],
		rimCool: [0x8f_a8_ff, 2.6],
		sky: [0xff_c9_a0, 1.1],
	},
	map: { ...NOON, name: "The map's own" },
	noon: NOON,
	spot: {
		exposure: 1.15,
		fill: [0xff_f0_e0, 0.15],
		ground: 0x1c_14_10,
		key: [0xff_f1_d0, 4.4],
		name: "Spotlight",
		rim: [0xff_f6_e6, 4],
		rimCool: [0xdf_e8_ff, 0.6],
		sky: [0xff_f4_e6, 0.35],
	},
	studio: {
		exposure: 1.2,
		// Cool against the warm key, as TF2's own shading has it.
		fill: [0xe0_ea_ff, 0.95],
		ground: 0x6b_56_46,
		key: [0xff_e6_c4, 2.6],
		name: "Studio",
		rim: [0xff_f6_e6, 3.4],
		rimCool: [0xdf_e8_ff, 1.6],
		sky: [0xff_f4_e6, 1.9],
	},
};

export function isLightId(value: string): value is LightId {
	return (LIGHT_IDS as readonly string[]).includes(value);
}

/** A map's own light, in stage space: its ambient and its sun, `direction`
 * being the way the sunlight travels; `here` is TF2's light where the mercs
 * stand, when the map has it. */
export interface MapLight {
	ambient: string;
	here?: {
		/** LightProbe coefficients, 9 colours as flat r, g, b. */
		sh: readonly number[];
		/** The sun's linear intensity and how much of it reaches them,
		 * 0 to 1. */
		sun: { intensity: readonly [number, number, number]; reaches: number };
	};
	sun: { color: string; direction: readonly [number, number, number] };
}

/** How far the key lamp stands from the merc along the sun's line. */
const SUN_DISTANCE = 5;
/** How much of the map's ambient colour reaches the floor side. */
const GROUND_SHARE = 0.45;
/** Light (a luxel's units) at which the rims and reflections are full. */
const FULL_ROOM = 0.5;
const MIN_ROOM = 0.12;
/** Light where the mercs stand at which the camera's exposure is 1: about
 * a sunlit yard. */
const EXPOSED_LIGHT = 0.8;
/** The most the camera opens up in a dark room. TF2's own auto exposure
 * stops at 2 as well (mat_autoexposure_max; 2Fort keeps it from 0.8 up). */
const MAX_EXPOSURE = 2;
/** How much of the sun counts as light where the mercs stand: it lights
 * one side of them. */
const SUN_SHARE = 0.3;
/** The least light the mercs are drawn in, in a luxel's units: about the
 * shade of a lamp-lit yard at night (Doublecross's is 0.06 to 0.1, Harvest
 * Event's porch 0.07; a day map's shade is 0.2 and up). */
const MERC_FLOOR = 0.15;
/** The most the mercs' light is lifted to reach it. */
const MAX_LIFT = 2.5;
const ROOM_REFLECTION = 0.45;
/** How much of the rig's light the mercs and their items show, so that paint
 * and cloth keep the colour they have in the game (surfaceLight). TF2's own
 * light on a map is the game's already, and is shown in full. */
export const RIG_SHARE = 0.62;

/** Where each lamp of the rig stands, looking at the merc. */
const RIG: Readonly<
	Record<"fill" | "key" | "rim" | "rimCool", [number, number, number]>
> = {
	fill: [0.6, 1.2, 5],
	key: [-2, 3, 4],
	rim: [2.5, 2.5, -3],
	rimCool: [-3, 2, -2.5],
};

/** The light where the mercs stand, in a luxel's units: the even part of
 * their probe (back from three's irradiance basis) and a share of the sun
 * that reaches them. */
export function lightHere(here: NonNullable<MapLight["here"]>): number {
	const even = ((here.sh[0] ?? 0) * 0.886_227) / Math.PI;
	return even + SUN_SHARE * Math.max(...here.sun.intensity) * here.sun.reaches;
}

/** The camera's exposure for that light, as TF2's auto exposure sets it:
 * 1 in the sun, opening up to MAX_EXPOSURE as the room gets darker, so a
 * basement reads as a dim room and not as a black one. */
export function mapExposure(light: number): number {
	return Math.min(
		MAX_EXPOSURE,
		Math.max(1, EXPOSED_LIGHT / Math.max(light, 1e-6))
	);
}

/** How much the mercs' own light is lifted where they stand in less than
 * MERC_FLOOR: 1 in a lit room, MAX_LIFT at most in the dark. */
export function mercLift(light: number): number {
	return Math.min(MAX_LIFT, Math.max(1, MERC_FLOOR / Math.max(light, 1e-6)));
}

type Lamps = Record<keyof typeof RIG, Three.DirectionalLight>;

/** The parts of three the rig takes, so a scene that imports three piece by
 * piece need not bring the rest in. */
export interface RigKit {
	RoomEnvironment: StageKit["RoomEnvironment"];
	THREE: Pick<
		typeof Three,
		| "DirectionalLight"
		| "NeutralToneMapping"
		| "PMREMGenerator"
		| "SRGBColorSpace"
	>;
}

/** The tone mapping every scene shares, and the room its surfaces reflect. */
function roomLight(
	{ RoomEnvironment, THREE }: RigKit,
	renderer: Three.WebGLRenderer
): Three.Texture {
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.toneMapping = THREE.NeutralToneMapping;
	const pmrem = new THREE.PMREMGenerator(renderer);
	const room = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
	pmrem.dispose();
	return room;
}

function rigLamps({ THREE }: RigKit): Lamps {
	return {
		fill: new THREE.DirectionalLight(),
		key: new THREE.DirectionalLight(),
		rim: new THREE.DirectionalLight(),
		rimCool: new THREE.DirectionalLight(),
	};
}

/** Stands each lamp at its place in the rig, coloured by the mood. */
function setLamps(lamps: Lamps, preset: LightPreset, share = 1) {
	for (const name of Object.keys(lamps) as (keyof Lamps)[]) {
		const [color, strength] = preset[name];
		const [x, y, z] = RIG[name];
		lamps[name].color.setHex(color);
		lamps[name].intensity = strength * share;
		lamps[name].position.set(x, y, z);
	}
}

/** How strong the lamps are over real metal, which has the whole room to
 * reflect as well. */
const METAL_LAMPS = 0.5;

/**
 * Lights a scene of real metal and enamel (badges, medals, trophies) with
 * the studio's lamps. Metal shows only what it reflects, so the room is at
 * full strength and stands in for the sky light; the lamps give it the same
 * warm key, cool fill and rims as the mercs.
 */
export function lightMetal(
	kit: RigKit,
	renderer: Three.WebGLRenderer,
	scene: Three.Scene
): void {
	scene.environment = roomLight(kit, renderer);
	scene.environmentIntensity = 1;
	renderer.toneMappingExposure = LIGHTS.studio.exposure;
	const lamps = rigLamps(kit);
	setLamps(lamps, LIGHTS.studio, METAL_LAMPS);
	scene.add(...Object.values(lamps));
}

export interface Lighting {
	dispose: () => void;
	/** The mood now. */
	readonly id: LightId;
	/** Changes the mood at once. */
	set: (id: LightId) => void;
	/** The light the "map" mood uses: the map's own, or null for none (2Fort
	 * noon). Applied at once when the mood is "map". */
	setMap: (light: MapLight | null) => void;
}

/** Lights a scene with one of the moods; `set` changes it later. */
export function createLighting(
	kit: StageKit,
	renderer: Three.WebGLRenderer,
	scene: Three.Scene,
	light: LightId = "studio"
): Lighting {
	const { THREE } = kit;
	const room = roomLight(kit, renderer);
	scene.environment = room;
	scene.environmentIntensity = ROOM_REFLECTION;

	const sky = new THREE.HemisphereLight();
	const probe = new THREE.LightProbe();
	probe.intensity = 0;
	const lamps = rigLamps(kit);
	// set() stands each lamp at its place in the rig.
	scene.add(sky, probe, ...Object.values(lamps));

	const share = surfaceLight(renderer);
	let current = light;
	let mapLight: MapLight | null = null;

	/** TF2's light where the mercs stand: the probe, the sun only where it
	 * reaches, and no stage fill; rims and reflections as bright as the
	 * room; all but the sun lifted in the dark (mercLift). */
	function inTheGame(here: NonNullable<MapLight["here"]>) {
		const preset = LIGHTS.map;
		probe.sh.fromArray([...here.sh]);
		probe.intensity = 1;
		sky.intensity = 0;
		lamps.fill.intensity = 0;
		const [r, g, b] = here.sun.intensity;
		const strongest = Math.max(r, g, b, 1e-6);
		lamps.key.color.setRGB(
			r / strongest,
			g / strongest,
			b / strongest,
			THREE.LinearSRGBColorSpace
		);
		// three's diffuse divides a lamp's light by pi.
		lamps.key.intensity = Math.PI * strongest * here.sun.reaches;
		const level = lightHere(here);
		const lift = mercLift(level);
		probe.intensity = lift;
		const full = Math.min(1, Math.max(MIN_ROOM, (level * lift) / FULL_ROOM));
		lamps.rim.intensity = preset.rim[1] * full;
		lamps.rimCool.intensity = preset.rimCool[1] * full;
		scene.environmentIntensity = ROOM_REFLECTION * full;
		renderer.toneMappingExposure = mapExposure(level);
		share.value = 1;
	}

	function set(id: LightId) {
		current = id;
		const preset = LIGHTS[id];
		renderer.toneMappingExposure = preset.exposure;
		share.value = RIG_SHARE;
		scene.environmentIntensity = ROOM_REFLECTION;
		probe.intensity = 0;
		sky.color.setHex(preset.sky[0]);
		sky.intensity = preset.sky[1];
		sky.groundColor.setHex(preset.ground);
		setLamps(lamps, preset);
		if (id === "map" && mapLight) {
			const [dx, dy, dz] = mapLight.sun.direction;
			const length = Math.hypot(dx, dy, dz) || 1;
			// The lamp stands where the sunlight comes from, above the floor.
			lamps.key.position.set(
				(-dx / length) * SUN_DISTANCE,
				Math.max(0.5, (-dy / length) * SUN_DISTANCE),
				(-dz / length) * SUN_DISTANCE
			);
			lamps.key.color.set(mapLight.sun.color);
			sky.color.set(mapLight.ambient);
			sky.groundColor.set(mapLight.ambient).multiplyScalar(GROUND_SHARE);
			if (mapLight.here) {
				inTheGame(mapLight.here);
			}
		}
	}
	set(light);

	return {
		dispose() {
			probe.removeFromParent();
			probe.dispose();
			for (const lamp of [sky, ...Object.values(lamps)]) {
				lamp.removeFromParent();
				lamp.dispose();
			}
			if (scene.environment === room) {
				scene.environment = null;
			}
			room.dispose();
		},
		get id() {
			return current;
		},
		set,
		setMap(next) {
			mapLight = next;
			if (current === "map") {
				set(current);
			}
		},
	};
}
