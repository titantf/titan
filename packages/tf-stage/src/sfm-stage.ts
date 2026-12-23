// The Easy SFM stage: a scene document played on a canvas. Mercs in their
// loadouts and team skins play their clips on one clock, props stand where
// they were put, the scene stands in a TF2 map or on its background, the
// camera follows its path, in one of the light moods and looks. The clock
// can play, pause and be scrubbed; any second of it can be written out as a
// still, a WebM clip or a GIF. An editor (scene-editor.ts) picks mercs,
// moves and turns them, turns their heads, and moves a free camera that
// can be kept as the scene's shot.
//
//   const stage = await createSfmStage(canvas);
//   const { problems } = await stage.load(scene);
//   stage.play();
//   const png = await stage.still(1920, 1080);

import type { Actor } from "./actor";
import { createBackdrop } from "./backdrop";
import { clearShot, resolvePath, type Shot, type Vec3 } from "./camera";
import { buildCast, type Cast, type CastChange, castFocus } from "./cast";
import { createClipLibrary } from "./clips";
import {
	type ClipOptions,
	exportGif,
	exportStill,
	exportVideo,
} from "./export";
import { keepInFrame, reframes } from "./framing";
import { createLookRenderer } from "./look";
import { createMapSet } from "./map-set";
import { fetchMaps } from "./maps";
import { floorPoint, pickActor } from "./picking";
import { shadowTexture } from "./room";
import { placeMerc, setMercGaze, setShot } from "./scene-edit";
import { parseScene, type SceneDoc, type SceneInput } from "./scene-schema";
import type {
	SceneClipOptions,
	SceneLoad,
	SfmStage,
	SfmStageOptions,
} from "./sfm-stage-types";
import { createSceneView } from "./sfm-view";
import { createStageCore } from "./stage-core";

export type {
	CameraMove,
	MercPlace,
	SceneClipOptions,
	SceneLoad,
	SfmStage,
	SfmStageOptions,
} from "./sfm-stage-types";

const FOV = 30;

export async function createSfmStage(
	canvas: HTMLCanvasElement,
	options: SfmStageOptions = {}
): Promise<SfmStage> {
	const core = await createStageCore(canvas, FOV, {
		...options,
		preserveDrawingBuffer: true,
	});
	const { base, kit, renderer, scene } = core;
	const { THREE } = kit;
	const look = createLookRenderer(kit, renderer);
	const library = createClipLibrary(base, core.load, core.classModel);
	const blob = shadowTexture(THREE);
	const backdrop = createBackdrop(kit, scene, () => view.touch());
	const mapSet = createMapSet(kit, scene, core.loadMap, base);

	let shown: SceneDoc | null = null;
	let cast: Cast | null = null;
	let path: { aspect: number; keys: ReturnType<typeof resolvePath> } | null =
		null;
	let clock = 0;
	let playing = false;
	let disposed = false;
	let token = 0;
	let selected: string | null = null;
	const cameraWatchers = new Set<(shot: Shot) => void>();
	/** Loads in turn, so each builds on the cast the one before left. */
	let queue: Promise<unknown> = Promise.resolve();

	const actors = (): readonly Actor[] => cast?.actors ?? [];
	const view = createSceneView(core, look, backdrop, canvas, {
		actors,
		keys(aspect) {
			if (!(shown && cast)) {
				return [];
			}
			if (path?.aspect !== aspect) {
				const all = castFocus(actors());
				const focus = (subject?: string) => {
					const one = actors().find((actor) => actor.merc.id === subject);
					return one ? castFocus([one]) : all;
				};
				const keys = resolvePath(shown.camera.path, focus, aspect);
				// In a map a framed shot must not look through a wall; a
				// camera placed by hand stays where it was put.
				path = {
					aspect,
					keys: keys.map((key, n) =>
						mapSet.active && !shown?.camera.path[n]?.position
							? { ...key, ...clearShot(key, mapSet.blocked) }
							: key
					),
				};
			}
			return path.keys;
		},
	});

	/** Scrolled away the film's clock runs on, but nothing is drawn. */
	let visible = true;
	const intersection = new IntersectionObserver((entries) => {
		visible = entries.at(-1)?.isIntersecting ?? true;
	});
	intersection.observe(canvas);

	/** The animation loop's last timestamp in ms, or null after a pause. */
	let last: number | null = null;
	renderer.setAnimationLoop((now) => {
		const delta = last === null ? 0 : (now - last) / 1000;
		last = now;
		if (!shown) {
			return;
		}
		if (playing) {
			clock = (clock + Math.min(delta, 0.1)) % shown.duration;
			options.onTime?.(clock);
			view.touch();
		}
		if (view.takeMoved()) {
			const moved = view.shot(clock);
			for (const listener of moved ? [...cameraWatchers] : []) {
				listener(moved as Shot);
			}
		}
		if (visible && view.dirty) {
			view.draw(clock);
		}
	});

	/** Lights the cast with the map's light where it stands. */
	function relight() {
		const all = actors();
		const feet = [0, 1, 2].map((axis) =>
			all.length === 0
				? 0
				: all.reduce(
						(sum, actor) => sum + (actor.merc.position[axis] ?? 0),
						0
					) / all.length
		) as [number, number, number];
		core.lighting.setMap(mapSet.lightAt(feet));
	}

	/** Puts a new cast on the stage: what it dropped off, what is new on. */
	function apply(change: CastChange) {
		for (const member of change.dropped) {
			look.undress(member.group);
			member.dispose();
		}
		for (const member of change.added) {
			scene.add(member.group);
			look.dress(member.group);
		}
		({ cast } = change);
		path = null;
		if (selected && !actors().some((actor) => actor.merc.id === selected)) {
			select(null);
		}
	}

	/** Why BLU mercs wear RED, or null: the site has no BLU skins yet. */
	async function skinProblem(doc: SceneDoc): Promise<string | null> {
		const blu = doc.mercs.some((merc) => merc.team === "blu");
		return blu && !(await core.skins.has("blu"))
			? "BLU skins are not converted on this site yet, so BLU mercs wear RED"
			: null;
	}

	async function show(doc: SceneDoc, live: () => boolean): Promise<string[]> {
		const maps = doc.map ? await fetchMaps(base) : [];
		const [change, mapProblem, teamProblem] = await Promise.all([
			buildCast(
				{
					base,
					classModel: core.classModel,
					clips: library,
					kit,
					load: core.load,
					scene,
					shadowTexture: blob,
					skins: core.skins,
				},
				doc,
				cast
			),
			mapSet.show(doc.map, maps, (done) => {
				if (live()) {
					options.onState?.("loading", done);
				}
			}),
			skinProblem(doc),
		]);
		if (!live()) {
			for (const member of change.added) {
				member.dispose();
			}
			return change.cast.problems;
		}
		apply(change);
		shown = doc;
		relight();
		core.lighting.set(doc.lighting);
		look.set(doc.look);
		view.setRoom(mapSet.extent * 2.5, mapSet.active ? null : 0);
		const backgroundProblem = await backdrop.set(doc.background, mapSet.sky);
		clock = Math.min(clock, doc.duration);
		view.touch();
		return [
			...change.cast.problems,
			...[mapProblem, teamProblem, backgroundProblem].filter(
				(line) => line !== null
			),
		];
	}

	function load(input: SceneInput): Promise<SceneLoad> {
		token += 1;
		const mine = token;
		const live = () => !disposed && mine === token;
		const doc = parseScene(input);
		options.onState?.("loading");
		const run = queue.then(async (): Promise<SceneLoad> => {
			if (!live()) {
				return { problems: [] };
			}
			try {
				const problems = await show(doc, live);
				if (live()) {
					options.onState?.("ready");
				}
				return { problems };
			} catch (error) {
				if (live()) {
					options.onState?.("failed");
				}
				throw error;
			}
		});
		queue = run.catch(() => undefined);
		return run;
	}

	function range(clipOptions: SceneClipOptions): ClipOptions {
		return {
			...clipOptions,
			from: clipOptions.from ?? 0,
			to: clipOptions.to ?? shown?.duration ?? 0,
		};
	}

	function needScene(): SceneDoc {
		if (!shown) {
			throw new Error("No scene is loaded");
		}
		return shown;
	}

	function needActor(id: string): Actor {
		const actor = actors().find((entry) => entry.merc.id === id);
		if (!actor) {
			throw new Error(`No merc "${id}" is on the stage`);
		}
		return actor;
	}

	/** Where the camera looks to frame a merc, or the whole cast. */
	function focusPoint(id: string | null): Vec3 {
		const focus = castFocus(id === null ? actors() : [needActor(id)]);
		const [x, y, z] = focus.center;
		return [x, y + focus.height * 0.55, z];
	}

	/** Slides the work camera, the least it can, to keep the heads of the
	 * merc (or the whole cast) in shot through their clips. */
	function keepHeads(id: string | null) {
		const now = view.shot(clock);
		const { head } = castFocus(id === null ? actors() : [needActor(id)]);
		if (!(now && head?.length)) {
			return;
		}
		const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight) || 1;
		const kept = keepInFrame(now, head, aspect);
		if (kept.target.some((value, axis) => value !== now.target[axis])) {
			view.move({ lookAt: kept.target }, clock);
		}
	}

	function select(id: string | null) {
		selected = id === null ? null : needActor(id).merc.id;
		view.ring.ring(id === null ? null : needActor(id));
		view.touch();
	}

	return {
		canvas,
		clips: library.list,
		dispose() {
			disposed = true;
			token += 1;
			if (cast) {
				for (const group of cast.groups) {
					look.undress(group);
				}
				cast.dispose();
				cast = null;
			}
			intersection.disconnect();
			view.dispose();
			mapSet.dispose();
			look.dispose();
			backdrop.dispose();
			blob.dispose();
			cameraWatchers.clear();
			core.dispose();
		},
		gaze(id, gaze) {
			const actor = needActor(id);
			shown = setMercGaze(needScene(), id, gaze);
			actor.look(shown.mercs.find((merc) => merc.id === id)?.gaze ?? null);
			view.touch();
		},
		gif(clipOptions) {
			needScene();
			return exportGif(view.recordable, range(clipOptions));
		},
		groundAt(clientX, clientY) {
			const aimed = view.aim(clientX, clientY);
			return mapSet.active
				? mapSet.ground(aimed)
				: floorPoint(aimed.ray.origin, aimed.ray.direction);
		},
		screenAt: (point) => view.screenOf(point),
		keepShot(index = 0) {
			const kept = shown ? view.shot(clock) : null;
			if (!(shown && kept)) {
				return null;
			}
			shown = setShot(shown, kept, index);
			path = null;
			view.setView("shot", clock);
			return kept;
		},
		load,
		maps: () => fetchMaps(base),
		moveCamera({ focus, ...move }) {
			needScene();
			view.move(
				focus === undefined ? move : { ...move, lookAt: focusPoint(focus) },
				clock
			);
			if (reframes(move) || focus !== undefined) {
				keepHeads(focus ?? null);
			}
		},
		pause() {
			playing = false;
		},
		pick(clientX, clientY) {
			return pickActor(view.aim(clientX, clientY), actors());
		},
		place(id, change, placeOptions) {
			const actor = needActor(id);
			shown = placeMerc(needScene(), id, change);
			const merc = shown.mercs.find((entry) => entry.id === id);
			if (merc) {
				actor.place(merc.position, merc.facing);
				relight();
			}
			if (placeOptions?.reframe !== false) {
				path = null;
			}
			view.touch();
		},
		play() {
			playing = Boolean(shown);
			last = null;
		},
		get playing() {
			return playing;
		},
		get scene() {
			return shown;
		},
		seek(seconds) {
			const { duration } = needScene();
			clock = Math.min(Math.max(seconds, 0), duration);
			options.onTime?.(clock);
			view.touch();
		},
		select,
		get selected() {
			return selected;
		},
		setBackground(background) {
			return backdrop.set(background, mapSet.sky);
		},
		setLight(light) {
			core.lighting.set(light);
			view.touch();
		},
		setLook(next) {
			look.set(next);
			view.touch();
		},
		setView(next) {
			view.setView(next, clock);
		},
		shot: () => view.shot(clock),
		still(width, height, t) {
			needScene();
			return exportStill(view.recordable, t ?? clock, width, height);
		},
		time: () => clock,
		video(clipOptions, method) {
			needScene();
			return exportVideo(view.recordable, range(clipOptions), method);
		},
		get view() {
			return view.view;
		},
		watchCamera(listener) {
			cameraWatchers.add(listener);
			return () => cameraWatchers.delete(listener);
		},
	};
}
