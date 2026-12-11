// Layout only, never shown: what the map database admin draws its skeletons
// from while the list and a map load. Pictures point at a blank inline image
// so the sample loads nothing.
import type {
	MapAdminDetail,
	MapAdminList,
	MapAdminRow,
	MapAdminShot,
} from "@hype/contracts/maps-admin";
import type { MapMode } from "@hype/contracts/maps-limits";

const BLANK_PICTURE =
	"data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const shot = (
	id: string,
	camera: string,
	status: MapAdminShot["status"]
): MapAdminShot => ({
	bspCrc: "a1b2c3d4",
	camera,
	height: 1080,
	id,
	kind: "spectator",
	status,
	takenAt: "2026-11-28T09:00:00.000Z",
	tint: null,
	uploadedBy: null,
	url: BLANK_PICTURE,
	width: 1920,
});

export const SAMPLE_MAP_DETAIL: MapAdminDetail = {
	autoMode: "cp",
	autoTitle: "Badlands",
	capture: {
		bspCrc: "a1b2c3d4",
		cameraSource: "observer",
		camerasFound: 6,
		currentBspCrc: "a1b2c3d4",
		error: null,
		lastRunAt: "2026-11-28T09:00:00.000Z",
		overviewSource: "rig",
		status: "done",
	},
	coverId: "shot-1",
	creators: [{ name: "Map maker", profileUrl: null, steamId: null }],
	description:
		"Five control points across a dusty canyon, with the middle point out in the open and the last points behind narrow chokes.",
	mode: "cp",
	modeOverride: null,
	name: "cp_badlands",
	rating: { average: 4.3, count: 128, distribution: [4, 6, 12, 38, 68] },
	shots: [
		shot("shot-1", "mid_bridge", "approved"),
		shot("shot-2", "blu_spawn", "approved"),
		shot("shot-3", "red_last", "approved"),
		shot("shot-4", "spire", "pending"),
		shot("shot-5", "second_point", "pending"),
	],
	title: "Badlands",
	titleOverride: null,
	updatedAt: "2026-11-28T09:30:00.000Z",
	updatedBy: { name: "Staff member", profileId: "" },
	workshopId: null,
};

const row = (name: string, title: string, mode: MapMode): MapAdminRow => ({
	approvedShots: 4,
	capture: { lastRunAt: "2026-11-28T09:00:00.000Z", status: "done" },
	cover: null,
	mode,
	name,
	pendingShots: 1,
	rating: { average: 4.1, count: 64 },
	title,
});

export const SAMPLE_MAP_LIST: MapAdminList = {
	counts: { all: 8, failed: 0, nocover: 1, review: 3 },
	items: [
		row("cp_badlands", "Badlands", "cp"),
		row("cp_granary", "Granary", "cp"),
		row("koth_harvest", "Harvest", "koth"),
		row("koth_viaduct", "Viaduct", "koth"),
		row("pl_upward", "Upward", "pl"),
		row("pl_badwater", "Badwater Basin", "pl"),
		row("cp_process", "Process", "cp"),
		row("pl_borneo", "Borneo", "pl"),
	],
	nextCursor: null,
	total: 8,
};
