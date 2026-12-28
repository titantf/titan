/**
 * Staff console: add a map to the game servers (`/api/servers/admin/map-adds*`,
 * titantf/titan#1489).
 *
 * Staff drop a map (.bsp, with its .nav and .pop files) or name a Steam
 * Workshop map, and pick where it plays. The `map-adds` job then does the
 * steps below, one after the other. No zod here: the web page imports this
 * file to check the files before anything is sent.
 */
import { heldMap, heldMapMessage } from "./held-maps";
import { isPoolMap, POOL_MAP_HINT } from "./staff-map-pools";
import { isMissionOfMap, MISSION_FILE_MAX_BYTES } from "./staff-mission-pools";

export const MAP_ADDS_PATH = "/api/servers/admin/map-adds";
/** One path for every part, so the API can let it take a bigger body. */
export const MAP_PARTS_PATH = "/api/servers/admin/map-uploads/part";

const MB = 1024 * 1024;
/** A file is sent in parts of this size; only the last one is smaller. */
export const MAP_PART_BYTES = 8 * MB;
/** Most missions with one map. */
export const MAP_ADD_MISSIONS_MAX = 20;
/** Most servers, templates or pools of one add. */
export const MAP_ADD_PLACES_MAX = 200;
/** Uploaded parts wait this long in the private bucket. */
export const MAP_PARTS_KEPT_DAYS = 7;

export const MAP_FILE_KINDS = ["bsp", "nav", "pop"] as const;
export type MapFileKind = (typeof MAP_FILE_KINDS)[number];

/** Biggest file of each kind, as it is before it is made smaller. */
export const MAP_FILE_MAX_BYTES: Record<MapFileKind, number> = {
	bsp: 1024 * MB,
	nav: 128 * MB,
	pop: MISSION_FILE_MAX_BYTES,
};
/** Biggest `.bsp.bz2` the game servers take (game/server/mapfetch.py). */
export const MAP_STORED_MAX_BYTES = 600 * MB;

export const MAP_ADD_STEPS = [
	"fetch",
	"check",
	"store",
	"record",
	"pools",
	"servers",
] as const;
export type MapAddStepId = (typeof MAP_ADD_STEPS)[number];

export const MAP_ADD_STEP_LABEL: Record<MapAddStepId, string> = {
	check: "Check the files",
	fetch: "Get the files",
	pools: "Add it to the pools",
	record: "Add it to the map list",
	servers: "Copy it to the servers",
	store: "Put it on the download storage",
};

/**
 * waiting: something outside is missing, it is tried again by itself.
 * failed: tried again by itself a few times, then by Retry.
 */
export const MAP_ADD_STATES = [
	"pending",
	"running",
	"waiting",
	"failed",
	"done",
	"skipped",
] as const;
export type MapAddState = (typeof MAP_ADD_STATES)[number];

/** `offline`: it gets the map by itself the first time it is played. */
export const MAP_ADD_SERVER_STATES = [
	"pending",
	"waiting",
	"failed",
	"done",
	"offline",
] as const;
export type MapAddServerState = (typeof MAP_ADD_SERVER_STATES)[number];

export const MAP_ADD_SOURCES = ["upload", "workshop"] as const;
export type MapAddSource = (typeof MAP_ADD_SOURCES)[number];

/** Where a new map goes. */
export interface MapAddPlaces {
	/** Map pools that get the map. */
	poolIds: string[];
	serverIds: string[];
	/** Every server of these templates gets it too. */
	templateIds: string[];
}

export interface MapAddFile {
	kind: MapFileKind;
	/** With its ending, lower case. */
	name: string;
	size: number;
}

export interface MapAddStep {
	at: string | null;
	id: MapAddStepId;
	/** In words for staff. */
	message: string;
	state: MapAddState;
}

export interface MapAddServer {
	message: string;
	serverId: string;
	state: MapAddServerState;
}

/** An upload whose job has not started: what is there of its files. */
export interface MapAddUpload {
	/** The one who asks started it: only they can send the rest. */
	mine: boolean;
	/** The parts (from 0) that are there, by the name of the file. */
	parts: { file: string; got: number[] }[];
}

export interface MapAdd extends MapAddPlaces {
	addedBy: string;
	/** A step or a server failed or waits: Retry goes on from there. */
	canRetry: boolean;
	createdAt: string | null;
	files: MapAddFile[];
	id: string;
	map: string;
	/** The job still works on it. */
	open: boolean;
	servers: MapAddServer[];
	source: MapAddSource;
	steps: MapAddStep[];
	/** Of the Workshop item; "" for an upload. */
	title: string;
	/** Null once the job was started, and for a Workshop map. */
	upload: MapAddUpload | null;
	workshopId: string | null;
}

export interface MapAddList {
	/** Newest first: every one that is not through, and the newest others. */
	items: MapAdd[];
	/** False while the API server has no key for the download storage. */
	storageReady: boolean;
	/** How many there are; `items` leaves out old ones that are through. */
	total: number;
	/** False while there is no private bucket for uploaded parts. */
	uploadsReady: boolean;
}

/** A Workshop item before it is added. */
export interface WorkshopMap {
	id: string;
	/** The map's file name when the item says it, else "". */
	map: string;
	pictureUrl: string;
	size: number;
	title: string;
}

/** What the browser says about a file before it sends it. */
export interface NewMapFile {
	name: string;
	size: number;
}

export type MapFilePlan =
	| { files: MapAddFile[]; map: string; problem: null }
	| { files: []; map: string; problem: string };

const ENDING_RE = /\.([a-z0-9]+)$/u;
const ARCHIVES = new Set(["7z", "bz2", "gz", "rar", "tar", "vpk", "xz", "zip"]);
const isKind = (value: string): value is MapFileKind =>
	(MAP_FILE_KINDS as readonly string[]).includes(value);

const sizeText = (bytes: number): string =>
	bytes >= MB ? `${Math.round(bytes / MB)} MB` : `${bytes / 1024} KB`;

/** Why servers cannot have a map with this name; null when they can. */
export function mapNameProblem(map: string): string | null {
	if (!(isPoolMap(map) && map === map.toLowerCase())) {
		return `"${map}" is not a map name. ${POOL_MAP_HINT}, in lower case`;
	}
	const held = heldMap(map);
	return held ? `${map}: ${heldMapMessage(held)}` : null;
}

/** One file by its name and size; a text says why it cannot be taken. */
function readFile({ name, size }: NewMapFile): MapAddFile | string {
	const clean = name.trim().toLowerCase();
	const ending = ENDING_RE.exec(clean)?.[1] ?? "";
	if (ARCHIVES.has(ending)) {
		return `${name} is an archive. Unpack it and drop the .bsp, .nav and .pop files`;
	}
	if (!isKind(ending)) {
		return `${name} is not a .bsp, .nav or .pop file`;
	}
	if (!Number.isInteger(size) || size <= 0) {
		return `${name} is empty`;
	}
	if (size > MAP_FILE_MAX_BYTES[ending]) {
		return `${name} is bigger than ${sizeText(MAP_FILE_MAX_BYTES[ending])}`;
	}
	return { kind: ending, name: clean, size };
}

/** The file's name without its ending. */
export const baseName = (file: string): string =>
	file.slice(0, Math.max(0, file.lastIndexOf(".")));

function setProblem(files: readonly MapAddFile[], map: string): string | null {
	const navs = files.filter((file) => file.kind === "nav");
	const missions = files.filter((file) => file.kind === "pop");
	const [nav] = navs;
	if (navs.length > 1) {
		return "One map has one .nav file";
	}
	if (nav && baseName(nav.name) !== map) {
		return `${nav.name} must be called ${map}.nav`;
	}
	if (missions.length > MAP_ADD_MISSIONS_MAX) {
		return `Add ${MAP_ADD_MISSIONS_MAX} missions at most at once`;
	}
	if (missions.length > 0 && !map.startsWith("mvm_")) {
		return "Only a Mann vs. Machine map (mvm_…) has .pop files";
	}
	const seen = new Set<string>();
	for (const { name } of missions) {
		const mission = baseName(name);
		if (!(isPoolMap(mission) && isMissionOfMap(mission, map))) {
			return `${name} must start with ${map}_`;
		}
		if (mission.length <= map.length + 1) {
			return `${name} needs a name of its own, such as ${map}_adv_example.pop`;
		}
		if (seen.has(mission)) {
			return `${name} is there twice`;
		}
		seen.add(mission);
	}
	return null;
}

/** The files of one map, checked by name and size before anything is sent. */
export function planMapFiles(input: readonly NewMapFile[]): MapFilePlan {
	const files: MapAddFile[] = [];
	const refuse = (text: string, name = ""): MapFilePlan => ({
		files: [],
		map: name,
		problem: text,
	});
	for (const file of input) {
		const read = readFile(file);
		if (typeof read === "string") {
			return refuse(read);
		}
		files.push(read);
	}
	const maps = files.filter((file) => file.kind === "bsp");
	const [bsp] = maps;
	if (!bsp) {
		return refuse("Drop the map itself too: its .bsp file");
	}
	if (maps.length > 1) {
		return refuse("Add one map at a time: there is more than one .bsp file");
	}
	const map = baseName(bsp.name);
	const problem = mapNameProblem(map) ?? setProblem(files, map);
	return problem ? refuse(problem, map) : { files, map, problem: null };
}

/** How many parts a file has. */
export const partCount = (size: number): number =>
	Math.ceil(size / MAP_PART_BYTES);

/** The size of one part (from 0); 0 when the file has no such part. */
export const partSize = (size: number, part: number): number =>
	Math.max(0, Math.min(MAP_PART_BYTES, size - part * MAP_PART_BYTES));

const WORKSHOP_ID_RE = /^\d{6,20}$/u;
const WORKSHOP_HOSTS = new Set([
	"steamcommunity.com",
	"www.steamcommunity.com",
]);

/** The item id of a Workshop link, or of the id itself; null when neither. */
export function workshopIdOf(text: string): string | null {
	const value = text.trim();
	if (WORKSHOP_ID_RE.test(value)) {
		return value;
	}
	if (!URL.canParse(value)) {
		return null;
	}
	const url = new URL(value);
	const id = url.searchParams.get("id") ?? "";
	return WORKSHOP_HOSTS.has(url.hostname) &&
		url.pathname.includes("/filedetails") &&
		WORKSHOP_ID_RE.test(id)
		? id
		: null;
}

/** The page of a Workshop item. */
export const workshopUrl = (id: string): string =>
	`https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`;
