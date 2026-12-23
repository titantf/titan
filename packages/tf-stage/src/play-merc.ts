// One merc on a play stage: a real class model in his team's skin, playing
// whichever clip the game asks for, and able to say how far his drawn model
// reaches in the clips the game plays (so a game can hold him inside its
// own collision shape).

import type { ItemPick, TfClass } from "@hype/tf-equipped";
import type * as Three from "three";

import { createActor } from "./actor";
import type { createClipLibrary } from "./clips";
import type { StageKit } from "./kit";
import { createPoser } from "./poser";
import { sceneMercSchema } from "./scene-schema";
import type { createStageCore } from "./stage-core";
import type { TeamId } from "./team";
import { eachMesh, isSkinnedMesh } from "./tree";

export interface PlayMercSpec {
	/** The clip he starts in. */
	clip: string;
	cls: TfClass;
	/** Cosmetics he wears over his stock weapons (hats and miscs), each
	 * painted for his team; an item the catalog lacks is left off. */
	cosmetics?: readonly ItemPick[];
	team: TeamId;
}

/** How far a merc's drawn model reaches from the point he stands on, in
 * his own space (metres, before the group's scale): out from the upright
 * line through his feet, and up from them. */
export interface MercReach {
	height: number;
	radius: number;
}

export interface PlayMerc {
	dispose: () => void;
	/** Move and turn this; the merc stands on its origin. */
	group: Three.Group;
	/** How far he reaches across these clips, each looked at `samples`
	 * times through its length. Clips the class lacks are left out. */
	measure: (clips: readonly string[], samples?: number) => Promise<MercReach>;
	/** Plays a clip from its start (or from `at` seconds), looping or held on
	 * its last frame. A clip the class lacks leaves him as he was. */
	play: (clip: string, options?: { at?: number; loop?: boolean }) => void;
	/** Poses him at second `at` of a clip now, before any frame is drawn, for
	 * a still taken of him. A clip the class lacks leaves him as he was. */
	pose: (clip: string, at: number) => Promise<void>;
	/** How much of his shadow shows from the next frame on, 0 to 1. A game
	 * that lifts his group off the floor turns it down: the shadow lies at
	 * the group's origin and would hang in the air with him. */
	shade: (strength: number) => void;
}

export interface PlayMercDeps {
	base: string;
	core: Awaited<ReturnType<typeof createStageCore>>;
	kit: StageKit;
	library: ReturnType<typeof createClipLibrary>;
	shadowTexture: Three.Texture;
	/** Each merc's clock, moved on by the stage every frame. */
	tickers: Set<{ tick: (dt: number) => void }>;
}

/** The farthest any vertex of the meshes under `drawn` reaches, as posed
 * now, in the space of `space` (the merc's group). */
function reachNow(
	THREE: typeof Three,
	space: Three.Object3D,
	drawn: Three.Object3D
): MercReach {
	space.updateMatrixWorld(true);
	const toRoot = space.matrixWorld.clone().invert();
	const point = new THREE.Vector3();
	const local = new THREE.Matrix4();
	let radius = 0;
	let height = 0;
	eachMesh(drawn, (mesh) => {
		if (!mesh.visible) {
			return;
		}
		local.multiplyMatrices(toRoot, mesh.matrixWorld);
		const position = mesh.geometry.getAttribute("position");
		if (!position) {
			return;
		}
		for (let i = 0; i < position.count; i += 1) {
			if (isSkinnedMesh(mesh)) {
				mesh.getVertexPosition(i, point);
			} else {
				point.fromBufferAttribute(position, i);
			}
			point.applyMatrix4(local);
			radius = Math.max(radius, Math.hypot(point.x, point.z));
			height = Math.max(height, point.y);
		}
	});
	return { height, radius };
}

export async function createPlayMerc(
	deps: PlayMercDeps,
	spec: PlayMercSpec
): Promise<PlayMerc> {
	const { core, kit, library, tickers } = deps;
	const { THREE } = kit;
	const actor = await createActor({
		base: deps.base,
		classModel: core.classModel,
		clips: library,
		kit,
		load: core.load,
		merc: sceneMercSchema.parse({
			clip: spec.clip,
			cls: spec.cls,
			facing: 0,
			held: "primary",
			id: `play-${spec.cls}`,
			loadout: (spec.cosmetics ?? []).map((pick) => ({
				defindex: pick.defindex,
				slot: "cosmetic",
				...(pick.paint === undefined ? {} : { paint: pick.paint }),
				...(pick.style === undefined ? {} : { style: pick.style }),
			})),
			position: [0, 0, 0],
			team: spec.team,
		}),
		scene: core.scene,
		shadowTexture: deps.shadowTexture,
		skins: core.skins,
	});
	core.scene.add(actor.group);
	const poser = createPoser(THREE, actor.built.root);
	let current: { clip: Three.AnimationClip; loop: boolean } | null = actor.clip
		? { clip: actor.clip.clip, loop: true }
		: null;
	let time = 0;
	let token = 0;
	let shade = 1;
	const ticker = {
		tick(dt: number) {
			time += dt;
			if (!current) {
				return;
			}
			const { clip, loop } = current;
			const at = loop ? time % clip.duration : Math.min(time, clip.duration);
			poser.pose([{ clip, time: at, weight: 1 }]);
			actor.ground(shade);
		},
	};
	tickers.add(ticker);

	async function measure(
		clips: readonly string[],
		samples = 8
	): Promise<MercReach> {
		const loaded = await Promise.all(
			clips.map((name) => library.clip(spec.cls, name).catch(() => null))
		);
		const reach: MercReach = { height: 0, radius: 0 };
		for (const entry of loaded) {
			if (!entry) {
				continue;
			}
			for (let i = 0; i <= samples; i += 1) {
				const at = (entry.clip.duration * i) / samples;
				poser.pose([{ clip: entry.clip, time: at, weight: 1 }]);
				const now = reachNow(THREE, actor.group, actor.built.root);
				reach.height = Math.max(reach.height, now.height);
				reach.radius = Math.max(reach.radius, now.radius);
			}
		}
		// The next frame puts back the clip he is playing.
		ticker.tick(0);
		return reach;
	}

	return {
		dispose() {
			tickers.delete(ticker);
			poser.dispose();
			actor.dispose();
		},
		group: actor.group,
		measure,
		play(name, playOptions = {}) {
			token += 1;
			const mine = token;
			library
				.clip(spec.cls, name)
				.then((loaded) => {
					if (!loaded || mine !== token) {
						return;
					}
					current = { clip: loaded.clip, loop: playOptions.loop ?? true };
					time = playOptions.at ?? 0;
				})
				.catch(() => undefined);
		},
		async pose(name, at) {
			token += 1;
			const mine = token;
			const loaded = await library.clip(spec.cls, name);
			if (loaded && mine === token) {
				current = { clip: loaded.clip, loop: true };
				time = at;
				ticker.tick(0);
			}
		},
		shade(strength) {
			shade = strength;
		},
	};
}
