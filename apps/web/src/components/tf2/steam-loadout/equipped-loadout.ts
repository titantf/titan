// What the signed-in player has equipped in TF2, for the builder: read from
// the site's Steam route, turned into a builder loadout per class, and what
// went wrong in words when there is nothing to show. No React here.

import type { TfClass } from "@hype/contracts/tf2-creations/common";
import {
	type PlayerEquipped,
	playerEquippedSchema,
	TF2_STEAM_API_PATH,
	toLoadoutItems,
} from "@hype/contracts/tf2-steam";

import { ApiError, api } from "@/lib/api-client";

import type { LoadoutLink } from "../loadout-link";
import { payloadLoadout } from "../loadouts/loadout-payload";

export interface Trouble {
	/** Where the player can put it right. */
	link?: { href: string; label: string };
	text: string;
	title: string;
}

export const PROBLEMS = {
	"asked-too-often": {
		text: "Wait a few minutes, then retry.",
		title: "You fetched your loadout a lot just now",
	},
	"no-steam-account": {
		link: { href: "/settings/connections", label: "Link Steam" },
		text: "Link the Steam account you play TF2 on, then retry.",
		title: "No Steam account linked",
	},
	"nothing-equipped": {
		text: "Every class wears stock and nothing else. Equip something in TF2, then retry.",
		title: "You have nothing equipped in TF2",
	},
	offline: {
		text: "Check your connection, then retry.",
		title: "titan.tf didn't answer",
	},
	private: {
		link: {
			href: "https://steamcommunity.com/my/edit/settings",
			label: "Open Steam privacy settings",
		},
		text: "Steam shows what you have equipped only while your profile, game details and inventory are all public. Set them to Public, then retry.",
		title: "Your TF2 backpack is private",
	},
	"site-down": {
		text: "That's a problem on our side. Retry in a few minutes.",
		title: "Your loadout can't be fetched right now",
	},
	"steam-busy": {
		text: "It takes no more requests just now. Retry in a minute.",
		title: "Steam is busy",
	},
	"steam-down": {
		text: "Your loadout couldn't be read. Retry in a minute.",
		title: "Steam isn't answering",
	},
} as const satisfies Record<string, Trouble>;

export type TroubleId = keyof typeof PROBLEMS;

/** By the route's error code (TF2_STEAM_ERROR_CODES in the contracts). */
const BY_CODE: Readonly<Record<string, TroubleId | undefined>> = {
	RATE_LIMITED: "asked-too-often",
	STEAM_ACCOUNT_REQUIRED: "no-steam-account",
	STEAM_RATE_LIMITED: "steam-busy",
	STEAM_UNAVAILABLE: "steam-down",
};

/** What a failed read means to the player. */
export function troubleOf(error: unknown): TroubleId {
	if (error instanceof ApiError) {
		return BY_CODE[error.code] ?? "site-down";
	}
	// fetch rejects with a TypeError when the network is away.
	return error instanceof TypeError ? "offline" : "site-down";
}

/** Why an answer cannot fill the builder; null when it can. */
export function emptyTrouble({
	classes,
	private: hidden,
}: PlayerEquipped): TroubleId | null {
	if (hidden) {
		return "private";
	}
	return Object.values(classes).every((items) => items.length === 0)
		? "nothing-equipped"
		: null;
}

/** Asks the site; `refresh` has it ask Steam again. */
function readOwn(refresh: boolean): Promise<unknown> {
	return api.get<unknown>(
		`${TF2_STEAM_API_PATH}/me/equipped`,
		refresh ? { refresh: "true" } : undefined
	);
}

/**
 * The player's equipped items as Steam has them now. Steam is asked again
 * only so often; past that the site's own copy will do, unless there is
 * nothing in it: then the player is waiting for a change and is told to wait.
 */
export async function fetchEquipped(
	read: (refresh: boolean) => Promise<unknown> = readOwn
): Promise<PlayerEquipped> {
	try {
		return playerEquippedSchema.parse(await read(true));
	} catch (error) {
		if (!(error instanceof ApiError && error.code === "RATE_LIMITED")) {
			throw error;
		}
		const kept = playerEquippedSchema.parse(await read(false));
		if (emptyTrouble(kept)) {
			throw error;
		}
		return kept;
	}
}

/** One class as the player wears it in TF2. A class with nothing equipped
 * has an empty kit: stock weapons and no cosmetics. */
export function equippedLoadout(
	{ classes }: PlayerEquipped,
	cls: TfClass,
	name: string
): LoadoutLink {
	return payloadLoadout(
		{
			class: cls,
			held: "primary",
			items: toLoadoutItems(classes[cls]),
			schemaVersion: 1,
		},
		name
	);
}
