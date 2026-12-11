/**
 * The answers of the titan-mapshot plugin (game/render/titan-mapshot.sp).
 * Every line it prints starts with "MAPSHOT "; other console lines in the
 * same RCON answer are ignored. "MAPSHOT ERROR <text>" fails the command.
 */

export type Vec3 = [number, number, number];

/** Where the views came from (the admin page's `capture.cameraSource`). */
export type CameraSource = "devshot" | "observer" | "fallback";

export interface MapView {
	/** Pitch, yaw, roll. */
	ang: Vec3;
	fov: number;
	index: number;
	/** The camera's name in the map; "" when it has none. */
	name: string;
	/** Eye position. */
	pos: Vec3;
}

export interface ViewList {
	/** Cameras of `source` in the map (0 for the fallback; may exceed `views`). */
	found: number;
	source: CameraSource;
	views: MapView[];
}

export interface Box {
	maxs: Vec3;
	mins: Vec3;
}

export interface PlayArea {
	/** Bounds of the gameplay entities (spawns, objectives, health, ammo). */
	play: Box;
	/** Gameplay entities measured; 0 means `play` is meaningless. */
	samples: number;
	/** Height of the sky above them (or of the highest ceiling without sky). */
	sky: number;
	skyFound: boolean;
	/** worldspawn bounds, 3D skybox included. */
	world: Box;
}

export interface ClientState {
	map: string;
	/** Userid of the render client, null while it is not in game. */
	userid: number | null;
}

export interface Where {
	ang: Vec3;
	eye: Vec3;
	fov: number;
	/** Observer mode (7 is TF2's free camera). */
	observerMode: number;
	team: number;
}

const PREFIX = "MAPSHOT ";
const SPACES = /\s+/u;
const CAMERA_SOURCES: readonly string[] = ["devshot", "observer", "fallback"];

/** The MAPSHOT lines of an answer, prefix removed; throws on an ERROR line. */
export function mapshotLines(text: string): string[] {
	const lines = text
		.split("\n")
		.map((l) => l.trim())
		.filter((l) => l.startsWith(PREFIX))
		.map((l) => l.slice(PREFIX.length));
	const error = lines.find((l) => l.startsWith("ERROR "));
	if (error) {
		throw new Error(`titan-mapshot: ${error.slice("ERROR ".length)}`);
	}
	return lines;
}

function numbers(parts: string[], count: number, what: string): number[] {
	const out = parts.slice(0, count).map(Number);
	if (out.length !== count || out.some((n) => !Number.isFinite(n))) {
		throw new Error(`titan-mapshot: bad ${what} line: ${parts.join(" ")}`);
	}
	return out;
}

function vec(values: number[], from: number): Vec3 {
	return [values[from] ?? 0, values[from + 1] ?? 0, values[from + 2] ?? 0];
}

function requireEnd(lines: string[], what: string) {
	if (!lines.includes(`END ${what}`)) {
		throw new Error(
			`titan-mapshot: no "END ${what}" in the answer (plugin not loaded?)`
		);
	}
}

/** `sm_mapshot_views` */
export function parseViews(text: string): ViewList {
	const lines = mapshotLines(text);
	requireEnd(lines, "views");
	const sourceLine = lines.find((l) => l.startsWith("SOURCE "));
	const [source, found] = sourceLine?.split(SPACES).slice(1) ?? [];
	if (!(source && CAMERA_SOURCES.includes(source))) {
		throw new Error(
			`titan-mapshot: bad SOURCE line: ${sourceLine ?? "missing"}`
		);
	}
	const views = lines
		.filter((l) => l.startsWith("VIEW "))
		.map((l) => {
			// VIEW <i> <x> <y> <z> <pitch> <yaw> <roll> <fov> <name with spaces>
			const parts = l.split(" ").slice(1);
			const n = numbers(parts, 8, "VIEW");
			return {
				ang: vec(n, 4),
				fov: n[7] ?? 90,
				index: n[0] ?? 0,
				name: parts.slice(8).join(" ").trim(),
				pos: vec(n, 1),
			};
		});
	return {
		found: Number(found ?? 0),
		source: source as CameraSource,
		views,
	};
}

/** `sm_mapshot_area` */
export function parseArea(text: string): PlayArea {
	const lines = mapshotLines(text);
	requireEnd(lines, "area");
	const area = lines.find((l) => l.startsWith("AREA "));
	const world = lines.find((l) => l.startsWith("WORLD "));
	if (!(area && world)) {
		throw new Error("titan-mapshot: AREA or WORLD line missing");
	}
	const a = numbers(area.split(SPACES).slice(1), 9, "AREA");
	const w = numbers(world.split(SPACES).slice(1), 6, "WORLD");
	return {
		play: { maxs: vec(a, 4), mins: vec(a, 1) },
		samples: a[0] ?? 0,
		sky: a[7] ?? 0,
		skyFound: a[8] === 1,
		world: { maxs: vec(w, 3), mins: vec(w, 0) },
	};
}

/** `sm_mapshot_client` */
export function parseClient(text: string): ClientState {
	const line = mapshotLines(text).find((l) => l.startsWith("CLIENT "));
	if (!line) {
		throw new Error("titan-mapshot: no CLIENT line (plugin not loaded?)");
	}
	const [, id = "none", map = ""] = line.split(SPACES);
	const userid = id === "none" ? null : Number(id);
	return { map, userid: Number.isInteger(userid) ? userid : null };
}

/** `sm_mapshot_where` */
export function parseWhere(text: string): Where {
	const line = mapshotLines(text).find((l) => l.startsWith("WHERE "));
	if (!line) {
		throw new Error("titan-mapshot: no WHERE line");
	}
	const n = numbers(line.split(SPACES).slice(1), 9, "WHERE");
	return {
		ang: vec(n, 3),
		eye: vec(n, 0),
		fov: n[6] ?? 0,
		observerMode: n[7] ?? 0,
		team: n[8] ?? 0,
	};
}

/** Difference of two angles in degrees, wrapped to [0, 180]. */
export function angleGap(a: number, b: number): number {
	const d = Math.abs(((((a - b) % 360) + 540) % 360) - 180);
	return d;
}

/**
 * True when the client looks where it was put: eye within `slack` units and
 * pitch and yaw within 1 degree (the client sends its angles compressed).
 */
export function isAt(where: Where, pos: Vec3, ang: Vec3, slack = 2): boolean {
	const far = where.eye.some((v, i) => Math.abs(v - (pos[i] ?? 0)) > slack);
	return (
		!far &&
		angleGap(where.ang[0], ang[0]) <= 1 &&
		angleGap(where.ang[1], ang[1]) <= 1
	);
}
