// The titan 3D avatar without a picker: which look it is drawn from, drawing
// it and saving it. The picker (use-titan-avatar.ts) and the page itself, when
// the player puts on another pose (avatar-redraw-run.ts, #1969), share it.

import type {
	AvatarChoice,
	AvatarChoiceBody,
	AvatarClass,
} from "@hype/contracts/avatar-choice";
import type { AvatarTeam } from "@hype/contracts/avatar-look";
import {
	type WardrobeLoadout,
	wornPose,
} from "@hype/contracts/wardrobe-catalog";
import type { WornClassLook, WornLooks } from "@hype/contracts/worn-look";
import { DEFAULT_ASSET_BASE, fetchCatalog } from "@hype/tf-stage";
import type { QueryClient } from "@tanstack/react-query";

import { api, outcomeUncertain } from "@/lib/api-client";
import { removeUpload, uploadPicture } from "@/lib/media-upload";
import { type DrawnAvatar, drawAvatar } from "./avatar-still";

/** The choice and both pictures (GET /api/core/avatar). */
export const AVATAR_CHOICE_KEY = ["avatar-choice"] as const;

const DEFAULT_CLASS: AvatarClass = "soldier";

/** What a player last wore in game, as the profile's "Worn in game" card and
 * the podium read it. */
export const wornLooksQuery = (steamId: string) => ({
	queryFn: () => api.get<WornLooks>(`/api/worn-look/players/${steamId}`),
	queryKey: ["worn-look", steamId] as const,
	retry: 1,
	staleTime: 5 * 60_000,
});

/** A class as it comes, for one the player has not worn on Titan yet. */
const stockLook = (tfClass: AvatarClass): WornClassLook => ({
	class: tfClass,
	items: [],
	seenAt: "",
	team: "red",
});

/** The look of `wanted`; none takes the class the player wore last. */
export function lookOf(
	looks: readonly WornClassLook[] | undefined,
	wanted: AvatarClass | null
): { look: WornClassLook; worn: boolean } {
	const tfClass = wanted ?? looks?.[0]?.class ?? DEFAULT_CLASS;
	const worn = looks?.find((one) => one.class === tfClass);
	return { look: worn ?? stockLook(tfClass), worn: worn !== undefined };
}

export interface AvatarToSave {
	/** What the figure does in it (`wornPose`). */
	act: string;
	drawn: DrawnAvatar;
	team: AvatarTeam;
	tfClass: AvatarClass;
}

function send(blob: Blob, name: string) {
	const type = blob.type || "image/webp";
	return uploadPicture(
		new File([blob], `${name}.${type.split("/")[1] ?? "webp"}`, { type })
	);
}

const forget = (id: string) => removeUpload(id).catch(() => undefined);

/** Uploads the see-through pictures, then names them as the avatar. */
export async function saveAvatar({
	act,
	drawn: { motion, still },
	team,
	tfClass,
}: AvatarToSave): Promise<AvatarChoice> {
	const picture = await send(still, "avatar");
	let sheet: string | undefined;
	let named = false;
	try {
		if (motion) {
			sheet = (await send(motion.sheet, "avatar-moves")).id;
		}
		named = true;
		return await api.put<AvatarChoice>("/api/core/avatar", {
			act,
			kind: "loadout",
			...(motion && sheet
				? { motion: { frames: motion.frames, ms: motion.ms, upload: sheet } }
				: {}),
			team,
			tfClass,
			upload: picture.id,
		} satisfies AvatarChoiceBody);
	} catch (error) {
		// Without an answer they may be the avatar by now (#5317).
		if (!(named && outcomeUncertain(error))) {
			forget(picture.id);
			if (sheet) {
				forget(sheet);
			}
		}
		throw error;
	}
}

/** Draws the player's own avatar in what they wear. Throws where 3D cannot be
 * drawn. */
export async function drawOwnAvatar(
	queryClient: QueryClient,
	{
		steamId,
		tfClass: wanted,
		wardrobe,
	}: {
		steamId: string;
		tfClass: AvatarClass | null;
		wardrobe: WardrobeLoadout;
	}
): Promise<AvatarToSave> {
	const { looks } = await queryClient.fetchQuery(wornLooksQuery(steamId));
	const { look } = lookOf(looks, wanted);
	const catalog = await fetchCatalog(DEFAULT_ASSET_BASE, look.class);
	const drawn = await drawAvatar(catalog, look, wardrobe);
	if (!drawn) {
		throw new Error("3D cannot be drawn on this device.");
	}
	return {
		act: wornPose(wardrobe),
		drawn,
		team: look.team,
		tfClass: look.class,
	};
}

/** Every place on the page shows the avatar that was saved. */
export function showSavedAvatar(
	queryClient: QueryClient,
	choice: AvatarChoice
): void {
	queryClient.setQueryData(AVATAR_CHOICE_KEY, choice);
	queryClient.invalidateQueries({
		predicate: ({ queryKey }) => queryKey[0] !== AVATAR_CHOICE_KEY[0],
	});
}
