import { describe, expect, test } from "bun:test";
import { ApiError } from "@hype/contracts/http-client";
import type { MapAdminDetail, MapAdminShot } from "@hype/contracts/maps-admin";
import type { DetailsDraft } from "./map-admin-logic";
import {
	canBeCover,
	checkUpload,
	draftFromDetail,
	FIELD,
	groupShots,
	isDraftDirty,
	isRouteMissing,
	nextCreatorKey,
	parseSteamId,
	parseWorkshopId,
	patchFromDraft,
	shotCaption,
	uploadErrorMessage,
	validateDraft,
} from "./map-admin-logic";

const shot = (id: string, over: Partial<MapAdminShot> = {}): MapAdminShot => ({
	bspCrc: "3f2a91c0",
	camera: null,
	height: 1080,
	id,
	kind: "spectator",
	status: "approved",
	takenAt: "2026-11-30T10:00:00.000Z",
	tint: "#6b5a44",
	uploadedBy: null,
	url: `https://media.example.test/${id}.webp`,
	width: 1920,
	...over,
});

const detail = (over: Partial<MapAdminDetail> = {}): MapAdminDetail => ({
	autoMode: "cp",
	autoTitle: "Badlands",
	capture: {
		bspCrc: "3f2a91c0",
		cameraSource: "observer",
		camerasFound: 6,
		currentBspCrc: "3f2a91c0",
		error: null,
		lastRunAt: "2026-11-30T10:00:00.000Z",
		overviewSource: "rig",
		status: "done",
	},
	coverId: null,
	creators: [
		{ name: "Example Mapper", profileUrl: null, steamId: "76561197960287930" },
	],
	description: null,
	mode: "cp",
	modeOverride: null,
	name: "cp_badlands",
	rating: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
	shots: [],
	title: "Badlands",
	titleOverride: null,
	updatedAt: null,
	updatedBy: null,
	workshopId: null,
	...over,
});

describe("isRouteMissing", () => {
	test("the API's catch-all 404 and a bare proxy 404 count", () => {
		expect(
			isRouteMissing(new ApiError(404, "NOT_FOUND", "No route for GET /x"))
		).toBe(true);
		expect(isRouteMissing(new ApiError(404, "HTTP_404", "Not Found"))).toBe(
			true
		);
	});
	test("a missing map, other errors and non-errors do not", () => {
		expect(
			isRouteMissing(new ApiError(404, "MAP_NOT_FOUND", "No such map"))
		).toBe(false);
		expect(isRouteMissing(new ApiError(500, "NOT_FOUND", "x"))).toBe(false);
		expect(isRouteMissing(null)).toBe(false);
		expect(isRouteMissing("404")).toBe(false);
	});
});

describe("parseSteamId", () => {
	test("empty is none, an id or a profiles link is the id", () => {
		expect(parseSteamId("  ")).toEqual({ value: null });
		expect(parseSteamId("76561197960287930")).toEqual({
			value: "76561197960287930",
		});
		expect(
			parseSteamId("https://steamcommunity.com/profiles/76561197960287930/")
		).toEqual({
			value: "76561197960287930",
		});
	});
	test("vanity links and junk get a reason", () => {
		expect(
			parseSteamId("https://steamcommunity.com/id/someone").error
		).toContain("Custom");
		expect(parseSteamId("12345").error).toContain("17-digit");
	});
});

describe("parseWorkshopId", () => {
	test("digits or a link with ?id=", () => {
		expect(parseWorkshopId("")).toEqual({ value: null });
		expect(parseWorkshopId("454118349")).toEqual({ value: "454118349" });
		expect(
			parseWorkshopId(
				"https://steamcommunity.com/sharedfiles/filedetails/?id=454118349&x=1"
			)
		).toEqual({ value: "454118349" });
		expect(parseWorkshopId("badlands").error).toBeString();
	});
});

describe("details draft", () => {
	test("an untouched draft changes nothing", () => {
		const d = detail();
		const draft = draftFromDetail(d);
		expect(validateDraft(draft)).toEqual({});
		expect(patchFromDraft(d, draft)).toEqual({});
		expect(isDraftDirty(d, draft)).toBe(false);
		expect(isDraftDirty(d, { ...draft, title: "  " })).toBe(false);
		expect(isDraftDirty(d, { ...draft, title: "Badlands 2" })).toBe(true);
		expect(isDraftDirty(d, { ...draft, creators: [] })).toBe(true);
	});

	test("only changed fields are sent, empty overrides clear to null", () => {
		const d = detail({ modeOverride: "koth", titleOverride: "Old name" });
		const draft: DetailsDraft = {
			...draftFromDetail(d),
			description: "  A desert map.  ",
			mode: "",
			title: "",
			workshopId: "https://steamcommunity.com/sharedfiles/filedetails/?id=42",
		};
		expect(patchFromDraft(d, draft)).toEqual({
			description: "A desert map.",
			mode: null,
			title: null,
			workshopId: "42",
		});
	});

	test("creators: added rows, links read as ids, keys stay unique", () => {
		const d = detail();
		const base = draftFromDetail(d);
		const key = nextCreatorKey(base);
		expect(key).toBe(1);
		const draft: DetailsDraft = {
			...base,
			creators: [
				...base.creators,
				{
					key,
					name: " Second ",
					steamId: "steamcommunity.com/profiles/76561197960287931",
				},
			],
		};
		expect(patchFromDraft(d, draft).creators).toEqual([
			{ name: "Example Mapper", steamId: "76561197960287930" },
			{ name: "Second", steamId: "76561197960287931" },
		]);
	});

	test("errors are keyed by the control id", () => {
		const draft: DetailsDraft = {
			creators: [{ key: 3, name: " ", steamId: "abc" }],
			description: "",
			mode: "",
			title: "x".repeat(61),
			workshopId: "nope",
		};
		expect(Object.keys(validateDraft(draft)).sort()).toEqual(
			[
				FIELD.creatorName(3),
				FIELD.creatorSteam(3),
				FIELD.title,
				FIELD.workshop,
			].sort()
		);
	});
});

describe("groupShots", () => {
	const shots = [
		shot("p1", { status: "pending" }),
		shot("o1", { kind: "overview" }),
		shot("a1"),
		shot("a2"),
		shot("h1", { status: "hidden" }),
	];

	test("the chosen cover goes first", () => {
		const g = groupShots(shots, "a2");
		expect(g.coverId).toBe("a2");
		expect(g.approved.map((s) => s.id)).toEqual(["a2", "o1", "a1"]);
		expect(g.pending.map((s) => s.id)).toEqual(["p1"]);
		expect(g.hidden.map((s) => s.id)).toEqual(["h1"]);
	});

	test("no cover, or one that cannot be, falls back to the first approved view", () => {
		expect(groupShots(shots, null).coverId).toBe("a1");
		expect(groupShots(shots, "o1").coverId).toBe("a1");
		expect(groupShots(shots, "h1").coverId).toBe("a1");
		expect(
			groupShots([shot("o2", { kind: "overview" })], null).coverId
		).toBeNull();
	});

	test("canBeCover", () => {
		expect(canBeCover(shot("x"))).toBe(true);
		expect(canBeCover(shot("x", { status: "pending" }))).toBe(false);
		expect(canBeCover(shot("x", { kind: "overview" }))).toBe(false);
	});
});

describe("captions and uploads", () => {
	test("shotCaption", () => {
		expect(shotCaption({ camera: "blu_spawn_2", kind: "spectator" })).toBe(
			"Blu spawn 2"
		);
		expect(shotCaption({ camera: null, kind: "overview" })).toBe(
			"Top-down view"
		);
		expect(shotCaption({ camera: " ", kind: "upload" })).toBe(
			"Uploaded picture"
		);
	});

	test("checkUpload", () => {
		expect(checkUpload({ size: 1000, type: "image/webp" })).toBeNull();
		expect(checkUpload({ size: 1000, type: "image/gif" })).toContain("PNG");
		expect(
			checkUpload({ size: 11 * 1024 * 1024, type: "image/png" })
		).toContain("10 MB");
	});

	test("uploadErrorMessage", () => {
		expect(uploadErrorMessage(new ApiError(404, "NOT_FOUND", "x"))).toContain(
			"not live yet"
		);
		expect(uploadErrorMessage(new ApiError(413, "HTTP_413", "x"))).toContain(
			"10 MB"
		);
		expect(
			uploadErrorMessage(new ApiError(422, "TOO_SMALL", "At least 1280 x 720."))
		).toBe("At least 1280 x 720.");
		expect(uploadErrorMessage(undefined)).toContain("Try again");
	});
});
