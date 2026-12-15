// The public shape of the Easy SFM stage (sfm-stage.ts builds it): its
// options, what a load answers, export ranges, merc and camera moves, and
// the stage's methods.

import type { Shot, Vec3 } from "./camera";
import type { FreeMove } from "./camera-move";
import type { ClipInfo } from "./clips";
import type { ClipOptions, VideoMethod } from "./export";
import type { ViewId } from "./free-view";
import type { LightId } from "./lighting";
import type { LookId } from "./look";
import type { MapInfo } from "./maps";
import type {
	SceneBackground,
	SceneDoc,
	SceneGaze,
	SceneInput,
} from "./scene-schema";
import type { StageCoreOptions } from "./stage-core";

export interface SfmStageOptions extends StageCoreOptions {
	/** Called as a scene loads (with how much of its map is in, from 0 to
	 * 1, while a map loads), is shown, or fails to load. */
	onState?: (state: "loading" | "ready" | "failed", progress?: number) => void;
	/** Called with the clock's second as it moves. */
	onTime?: (seconds: number) => void;
}

/** What did not go as written when a scene loaded; the scene plays anyway. */
export interface SceneLoad {
	problems: string[];
}

/** Export options: the whole scene unless `from` and `to` say otherwise. */
export type SceneClipOptions = Omit<ClipOptions, "from" | "to"> &
	Partial<Pick<ClipOptions, "from" | "to">>;

/** A merc's new mark or facing; what is left out stays. */
export interface MercPlace {
	facing?: number;
	position?: readonly [number, number, number];
}

/** A move of the camera by hand (a button, a key, a slider); what is left
 * out stays. */
export interface CameraMove extends Omit<FreeMove, "lookAt"> {
	/** Puts the look point on a merc (his id) or on the whole cast (null);
	 * the camera keeps its side and distance. */
	focus?: string | null;
}

export interface SfmStage {
	/** The canvas the stage draws on, for an editor to listen to. */
	readonly canvas: HTMLCanvasElement;
	/** Every clip a class can play, for a picker. */
	clips: (cls: string) => Promise<ClipInfo[]>;
	dispose: () => void;
	/** Has one merc look somewhere (or nowhere of his own, null) at once,
	 * without building anyone again. */
	gaze: (id: string, gaze: SceneGaze | null) => void;
	gif: (options: SceneClipOptions) => Promise<Blob>;
	/** The floor point under a canvas point (client pixels) in stage space:
	 * the map's walkable floor, or the y = 0 plane with no map. */
	groundAt: (
		clientX: number,
		clientY: number
	) => [number, number, number] | null;
	/** Makes the camera on screen shot `index` of the scene's path (the
	 * first by default) at once, as setShot does in a document, and goes
	 * back to the shot view. Answers the shot kept, for the screen's own
	 * document, or null while no scene is shown. */
	keepShot: (index?: number) => Shot | null;
	/** Shows a scene (validated, defaults filled in) once all of it is in.
	 * Mercs as they were keep their built actors and only move. */
	load: (scene: SceneInput) => Promise<SceneLoad>;
	/** Every TF2 map the site has, with its spots; none while there are
	 * none. */
	maps: () => Promise<MapInfo[]>;
	/** Moves the work camera by hand: round its look point, closer or
	 * further, across the picture, or onto a merc. Takes the free view
	 * first, starting from the shot on screen. */
	moveCamera: (move: CameraMove) => void;
	pause: () => void;
	/** The id of the merc under a canvas point (client pixels), or null. */
	pick: (clientX: number, clientY: number) => string | null;
	/** Moves or turns one merc at once, without building anyone again; the
	 * camera path frames the cast again unless `reframe` is false (during a
	 * drag). */
	place: (
		id: string,
		place: MercPlace,
		options?: { reframe?: boolean }
	) => void;
	play: () => void;
	readonly playing: boolean;
	/** The scene shown, every default filled in, every move made. */
	readonly scene: SceneDoc | null;
	/** Where a stage point shows on the canvas now, in client pixels, or
	 * null when it is behind the camera. */
	screenAt: (point: Vec3) => [number, number] | null;
	/** Moves the clock to this second and shows it. */
	seek: (seconds: number) => void;
	/** Rings a merc on the floor in the editor's view, or nobody. */
	select: (id: string | null) => void;
	readonly selected: string | null;
	/** Answers once it shows, with what went wrong or null. */
	setBackground: (background: SceneBackground) => Promise<string | null>;
	setLight: (light: LightId) => void;
	setLook: (look: LookId) => void;
	/** "shot": the scene's camera path. "free": a work camera to orbit, pan
	 * and zoom, starting from the shot on screen; exports always use the
	 * shot (keepShot makes the work camera the shot). */
	setView: (view: ViewId) => void;
	/** The camera on screen now as a shot; null while no scene is shown. */
	shot: () => Shot | null;
	/** A PNG of the scene at second `t` (the clock's by default). */
	still: (width: number, height: number, t?: number) => Promise<Blob>;
	/** The clock's second. */
	time: () => number;
	video: (options: SceneClipOptions, method?: VideoMethod) => Promise<Blob>;
	readonly view: ViewId;
	/** Calls `listener` with the work camera's shot each time it was moved
	 * somewhere and let go (a drag, a wheel step, moveCamera). Answers how
	 * to stop listening. */
	watchCamera: (listener: (shot: Shot) => void) => () => void;
}
