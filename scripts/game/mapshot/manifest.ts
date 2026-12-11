/**
 * What one capture run of one map produced (`manifest.json` next to the
 * pictures). Field names follow the map database contract
 * (packages/contracts/src/maps.ts `mapShotSchema`, `mapOverviewSchema`;
 * maps-admin.ts `mapCaptureStateSchema`): a shot here is a MapShot without
 * `url`, plus the local `file`; the uploader puts the file in R2 under
 * `maps/<map>/<bspCrc>/` and fills `url` from that key.
 */
import type { CameraSource } from "./protocol";

const FILE_EXTENSION_RE = /\.[^.]+$/u;

export const MANIFEST_VERSION = 1;

export type ShotKind = "spectator" | "overview";

export interface ManifestShot {
	/** Camera name from the map (`targetname` / `cameraname`); null without one. */
	camera: string | null;
	/** File name next to the manifest. */
	file: string;
	height: number;
	/** Unique per map version: `<bspCrc>-<file name without extension>`. */
	id: string;
	kind: ShotKind;
	/** When the shot was taken (ISO). */
	takenAt: string;
	/** Average colour, `#rrggbb`. */
	tint: string | null;
	width: number;
}

export interface ManifestOverview {
	posX: number;
	posY: number;
	/** Quarter turn; the rig's own overviews are never rotated. */
	rotate: boolean;
	/** World units per picture pixel. */
	scale: number;
	shotId: string;
}

export interface CaptureManifest {
	bspCrc: string;
	/** Where the spectator shots came from; null when the run failed before. */
	cameraSource: CameraSource | null;
	/** Cameras of `cameraSource` in the map (0 with the fallback). */
	camerasFound: number;
	/** Why the run failed, in plain words; null when it did not. */
	error: string | null;
	finishedAt: string;
	map: string;
	overview: ManifestOverview | null;
	/** `map-file`: the map's own resource/overviews file; `rig`: cl_leveloverview. */
	overviewSource: "map-file" | "rig" | null;
	/** The render setup the shots were made with. */
	rig: { overviewPx: number; window: { height: number; width: number } };
	shots: ManifestShot[];
	/** Start of the run (ISO): the admin page's `capture.lastRunAt`. */
	startedAt: string;
	status: "done" | "failed";
	version: typeof MANIFEST_VERSION;
	/** Problems that did not fail the run (a camera that would not take, say). */
	warnings: string[];
}

/** R2 key prefix of one map version (SPEC section 3). */
export function captureKey(map: string, bspCrc: string): string {
	return `maps/${map}/${bspCrc}`;
}

/** File name of the n-th spectator shot (from 1) and of the overview. */
export function shotFile(kind: ShotKind, n = 1): string {
	return kind === "overview"
		? "overview.webp"
		: `spectator-${String(n).padStart(2, "0")}.webp`;
}

export function shotId(bspCrc: string, file: string): string {
	return `${bspCrc}-${file.replace(FILE_EXTENSION_RE, "")}`;
}

/** A camera caption: the map's name for it, trimmed; null when empty. */
export function cameraCaption(name: string): string | null {
	const trimmed = name.trim();
	return trimmed === "" ? null : trimmed;
}

/** Map names are BSP file names: letters, digits, `_`, `-` and `.` only. */
export const MAP_NAME = /^[A-Za-z0-9_.-]{1,64}$/u;

export function assertMapName(map: string) {
	if (!MAP_NAME.test(map) || map.includes("..")) {
		throw new Error(`not a map name: ${JSON.stringify(map)}`);
	}
}
