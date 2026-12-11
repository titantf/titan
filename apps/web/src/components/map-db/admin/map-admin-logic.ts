import type { MapMode } from "@hype/contracts/maps";
import type {
	MapAdminDetail,
	MapAdminPatchBody,
	MapAdminShot,
} from "@hype/contracts/maps-admin";
import {
	MAP_CREATOR_NAME_MAX,
	MAP_DESCRIPTION_MAX,
	MAP_SHOT_UPLOAD_MAX_BYTES,
	MAP_SHOT_UPLOAD_TYPES,
	MAP_TITLE_MAX,
	STEAM_ID64_RE,
	WORKSHOP_ID_RE,
} from "@hype/contracts/maps-admin";

/** The one line every map database panel shows while its routes 404. */
export const ROUTES_NOT_LIVE = "Map database routes are not live yet";

/**
 * True when the API has no such route (yet): the server's catch-all answers
 * 404 `NOT_FOUND`, a proxy without the API answers `HTTP_404`. A missing map
 * is `MAP_NOT_FOUND` (see ADMIN-ROUTES.md), so it does not count.
 */
export function isRouteMissing(error: unknown): boolean {
	if (!(error && typeof error === "object")) {
		return false;
	}
	const { code, status } = error as { code?: unknown; status?: unknown };
	return status === 404 && (code === "NOT_FOUND" || code === "HTTP_404");
}

type Parsed =
	| { error: string; value?: undefined }
	| { error?: undefined; value: string | null };

const PROFILES_URL = /steamcommunity\.com\/profiles\/(?<steamId>\d+)/iu;
const VANITY_URL = /steamcommunity\.com\/id\//iu;
const WORKSHOP_URL = /[?&]id=(?<id>\d+)/u;
const CAMERA_SEPARATORS = /[_-]+/gu;

/** A SteamID64, or a steamcommunity.com/profiles/ link; empty is none. */
export function parseSteamId(input: string): Parsed {
	const text = input.trim();
	if (!text) {
		return { value: null };
	}
	const id = PROFILES_URL.exec(text)?.[1] ?? text;
	if (STEAM_ID64_RE.test(id)) {
		return { value: id };
	}
	if (VANITY_URL.test(text)) {
		return {
			error:
				"Custom profile links cannot be read here. Use the 17-digit SteamID64.",
		};
	}
	return {
		error: "Use a 17-digit SteamID64 or a steamcommunity.com/profiles/ link.",
	};
}

/** A Workshop file id, or a Workshop link with `?id=`; empty is none. */
export function parseWorkshopId(input: string): Parsed {
	const text = input.trim();
	if (!text) {
		return { value: null };
	}
	const id = WORKSHOP_URL.exec(text)?.[1] ?? text;
	if (WORKSHOP_ID_RE.test(id)) {
		return { value: id };
	}
	return { error: "Use the Workshop id (digits) or the Workshop link." };
}

export interface CreatorDraft {
	key: number;
	name: string;
	steamId: string;
}

/** The details form. Empty title or mode means "from the map name". */
export interface DetailsDraft {
	creators: CreatorDraft[];
	description: string;
	mode: MapMode | "";
	title: string;
	workshopId: string;
}

/** Form control ids (also the keys of `validateDraft`). */
export const FIELD = {
	creatorName: (key: number) => `creator-name-${key}`,
	creatorSteam: (key: number) => `creator-steam-${key}`,
	description: "map-description",
	mode: "map-mode",
	title: "map-title",
	workshop: "map-workshop",
} as const;

export function draftFromDetail(detail: MapAdminDetail): DetailsDraft {
	return {
		creators: detail.creators.map((c, key) => ({
			key,
			name: c.name,
			steamId: c.steamId ?? "",
		})),
		description: detail.description ?? "",
		mode: detail.modeOverride ?? "",
		title: detail.titleOverride ?? "",
		workshopId: detail.workshopId ?? "",
	};
}

/** A key no creator row of the draft uses yet. */
export function nextCreatorKey(draft: DetailsDraft): number {
	return draft.creators.reduce((max, c) => Math.max(max, c.key + 1), 0);
}

const comparable = (draft: DetailsDraft) =>
	JSON.stringify([
		draft.title.trim(),
		draft.mode,
		draft.description.trim(),
		draft.workshopId.trim(),
		draft.creators.map((c) => [c.name.trim(), c.steamId.trim()]),
	]);

/** The form differs from the saved map (drives Save and Discard). */
export function isDraftDirty(
	detail: MapAdminDetail,
	draft: DetailsDraft
): boolean {
	return comparable(draft) !== comparable(draftFromDetail(detail));
}

/** Inline errors by control id; an empty object when the draft is valid. */
export function validateDraft(draft: DetailsDraft): Record<string, string> {
	const errors: Record<string, string> = {};
	if (draft.title.trim().length > MAP_TITLE_MAX) {
		errors[FIELD.title] = `Use at most ${MAP_TITLE_MAX} characters.`;
	}
	if (draft.description.trim().length > MAP_DESCRIPTION_MAX) {
		errors[FIELD.description] =
			`Use at most ${MAP_DESCRIPTION_MAX} characters.`;
	}
	const workshop = parseWorkshopId(draft.workshopId);
	if (workshop.error) {
		errors[FIELD.workshop] = workshop.error;
	}
	for (const c of draft.creators) {
		const name = c.name.trim();
		if (!name) {
			errors[FIELD.creatorName(c.key)] = "Enter a name or remove this creator.";
		} else if (name.length > MAP_CREATOR_NAME_MAX) {
			errors[FIELD.creatorName(c.key)] =
				`Use at most ${MAP_CREATOR_NAME_MAX} characters.`;
		}
		const steam = parseSteamId(c.steamId);
		if (steam.error) {
			errors[FIELD.creatorSteam(c.key)] = steam.error;
		}
	}
	return errors;
}

/**
 * The PATCH body for what changed between the saved map and a valid draft
 * (empty when nothing changed). Call `validateDraft` first.
 */
export function patchFromDraft(
	detail: MapAdminDetail,
	draft: DetailsDraft
): MapAdminPatchBody {
	const body: MapAdminPatchBody = {};
	const title = draft.title.trim() || null;
	if (title !== detail.titleOverride) {
		body.title = title;
	}
	const mode = draft.mode || null;
	if (mode !== detail.modeOverride) {
		body.mode = mode;
	}
	const description = draft.description.trim() || null;
	if (description !== (detail.description ?? null)) {
		body.description = description;
	}
	const workshopId = parseWorkshopId(draft.workshopId).value ?? null;
	if (workshopId !== detail.workshopId) {
		body.workshopId = workshopId;
	}
	const creators = draft.creators.map((c) => ({
		name: c.name.trim(),
		steamId: parseSteamId(c.steamId).value ?? null,
	}));
	const saved = detail.creators.map((c) => ({
		name: c.name,
		steamId: c.steamId,
	}));
	if (JSON.stringify(creators) !== JSON.stringify(saved)) {
		body.creators = creators;
	}
	return body;
}

export interface ShotGroups {
	/** Approved, the cover first. */
	approved: MapAdminShot[];
	/** The cover the site shows: `coverId`, else the first approved non-overview. */
	coverId: string | null;
	hidden: MapAdminShot[];
	pending: MapAdminShot[];
}

/** A shot can be the cover when it is approved and not the top-down view. */
export function canBeCover(shot: MapAdminShot): boolean {
	return shot.status === "approved" && shot.kind !== "overview";
}

export function groupShots(
	shots: MapAdminShot[],
	coverId: string | null
): ShotGroups {
	const approved = shots.filter((s) => s.status === "approved");
	const chosen = approved.find((s) => s.id === coverId && canBeCover(s));
	const cover = chosen ?? approved.find(canBeCover) ?? null;
	return {
		approved: cover
			? [cover, ...approved.filter((s) => s !== cover)]
			: approved,
		coverId: cover?.id ?? null,
		hidden: shots.filter((s) => s.status === "hidden"),
		pending: shots.filter((s) => s.status === "pending"),
	};
}

/** "blu_spawn_2" becomes "Blu spawn 2"; no camera name falls back to the kind. */
export function shotCaption(
	shot: Pick<MapAdminShot, "camera" | "kind">
): string {
	const name = shot.camera?.replace(CAMERA_SEPARATORS, " ").trim();
	if (name) {
		return name.charAt(0).toUpperCase() + name.slice(1);
	}
	if (shot.kind === "overview") {
		return "Top-down view";
	}
	return shot.kind === "upload" ? "Uploaded picture" : "Spectator view";
}

/** Client check before the upload route sees the file; null when it may go. */
export function checkUpload(file: {
	size: number;
	type: string;
}): string | null {
	if (!(MAP_SHOT_UPLOAD_TYPES as readonly string[]).includes(file.type)) {
		return "Use a PNG, JPEG or WebP picture.";
	}
	if (file.size > MAP_SHOT_UPLOAD_MAX_BYTES) {
		return `The picture is over ${MAP_SHOT_UPLOAD_MAX_BYTES / 1024 / 1024} MB.`;
	}
	return null;
}

/** What to say when the upload route refused the file. */
export function uploadErrorMessage(error: unknown): string {
	if (isRouteMissing(error)) {
		return `${ROUTES_NOT_LIVE}. The upload route is not there.`;
	}
	const status = (error as { status?: unknown } | null)?.status;
	if (status === 413) {
		return (
			checkUpload({ size: Number.POSITIVE_INFINITY, type: "image/png" }) ??
			"Too big."
		);
	}
	if (status === 415) {
		return "Use a PNG, JPEG or WebP picture.";
	}
	if (error instanceof Error && error.message) {
		return error.message;
	}
	return "The upload failed. Try again.";
}
