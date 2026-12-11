// Steam's IEconItems_440/GetPlayerItems/v1 answer, turned into what each
// class wears. Every item in a backpack lists where it is equipped:
// "equipped": [{ "class": 3, "slot": 7 }] is Soldier's head. That is the
// loadout the player set in TF2 itself.

import { z } from "zod";
import type { ClassLoadout, Equipped, WornItem } from "./contract";
import { CUSTOM_NAME_MAX } from "./contract";
import type { TfClass } from "./positions";
import {
	LOADOUT_POSITION_BY_STEAM_SLOT,
	LOADOUT_POSITIONS,
	TF_CLASS_BY_STEAM_NUMBER,
	TF_CLASSES,
} from "./positions";

/** GetPlayerItems result statuses. */
export const PLAYER_ITEMS_STATUS = {
	invalidSteamId: 8,
	ok: 1,
	private: 15,
	unknownSteamId: 18,
} as const;

/** The attributes read, by their defindex in TF2's item schema. */
const ATTRIBUTE = {
	australium: 2027,
	effect: 134,
	festivized: 2053,
	killstreakTier: 2025,
	paintBlu: 261,
	paintRed: 142,
	sheen: 2014,
	styleOverride: 542,
} as const;

/**
 * Steam sends the number of a float attribute in float_value; its value is
 * the raw 32 bits. Every attribute read here is a float attribute.
 */
const attributeSchema = z.object({
	defindex: z.number(),
	float_value: z.number().optional(),
});

const itemSchema = z.object({
	attributes: z.array(attributeSchema).optional(),
	custom_name: z.string().optional(),
	defindex: z.number().int().min(0),
	equipped: z.array(z.object({ class: z.number(), slot: z.number() })),
	quality: z.number().int().min(0),
	style: z.number().int().min(0).optional(),
});

type SteamItem = z.infer<typeof itemSchema>;

/** Items are read one by one, so one odd item cannot hide the rest. */
const answerSchema = z.object({
	result: z.object({
		items: z.array(z.unknown()).optional(),
		status: z.number(),
		statusDetail: z.string().optional(),
	}),
});

/** A GetPlayerItems answer with no loadout: an error status, or not an answer at all (status null). */
export class PlayerItemsError extends Error {
	readonly status: number | null;

	constructor(status: number | null, detail?: string) {
		super(
			status === null
				? "Not a GetPlayerItems answer"
				: `GetPlayerItems status ${status}${detail ? `: ${detail}` : ""}`
		);
		this.name = "PlayerItemsError";
		this.status = status;
	}
}

function attributeNumber(item: SteamItem, defindex: number): number {
	const found = item.attributes?.find((entry) => entry.defindex === defindex);
	return Math.round(found?.float_value ?? 0);
}

/** The attribute as a positive whole number, or undefined. */
function positive(item: SteamItem, defindex: number): number | undefined {
	const value = attributeNumber(item, defindex);
	return value > 0 ? value : undefined;
}

function paintOf(item: SteamItem): WornItem["paint"] {
	const red = positive(item, ATTRIBUTE.paintRed);
	if (red === undefined || red > 0xff_ff_ff) {
		return;
	}
	const blu = positive(item, ATTRIBUTE.paintBlu);
	return { blu: blu !== undefined && blu <= 0xff_ff_ff ? blu : red, red };
}

/** The style shown: TF2 lets the style override attribute win over the picked style. */
function styleOf(item: SteamItem): number | undefined {
	const override = item.attributes?.find(
		(entry) => entry.defindex === ATTRIBUTE.styleOverride
	);
	if (override?.float_value !== undefined) {
		return Math.max(0, Math.round(override.float_value));
	}
	return item.style;
}

function customNameOf(item: SteamItem): string | undefined {
	const name = Array.from(item.custom_name?.trim() ?? "")
		.slice(0, CUSTOM_NAME_MAX)
		.join("");
	return name.length > 0 ? name : undefined;
}

/** Only the fields that are set, so answers stay small. */
function compact<T extends object>(value: T): T {
	return Object.fromEntries(
		Object.entries(value).filter(([, field]) => field !== undefined)
	) as T;
}

function wornItemOf(item: SteamItem): WornItem {
	const killstreak = positive(item, ATTRIBUTE.killstreakTier);
	return compact<WornItem>({
		australium: positive(item, ATTRIBUTE.australium) ? true : undefined,
		customName: customNameOf(item),
		defindex: item.defindex,
		effect: positive(item, ATTRIBUTE.effect),
		festivized: positive(item, ATTRIBUTE.festivized) ? true : undefined,
		killstreak: killstreak === undefined ? undefined : Math.min(killstreak, 3),
		paint: paintOf(item),
		quality: item.quality,
		sheen: killstreak ? positive(item, ATTRIBUTE.sheen) : undefined,
		style: styleOf(item),
	});
}

type Classes = Record<TfClass, ClassLoadout>;

function byClass(loadoutOf: (tfClass: TfClass) => ClassLoadout): Classes {
	return Object.fromEntries(
		TF_CLASSES.map((tfClass) => [tfClass, loadoutOf(tfClass)])
	) as Classes;
}

/** Each class's items keyed in loadout order, as TF2's loadout screen lists them. */
function inLoadoutOrder(classes: Classes): Classes {
	return byClass((tfClass) =>
		Object.fromEntries(
			LOADOUT_POSITIONS.flatMap((position) => {
				const item = classes[tfClass][position];
				return item ? [[position, item]] : [];
			})
		)
	);
}

export interface FromPlayerItemsOptions {
	/** When the backpack was read; now by default. */
	fetchedAt?: Date;
	/** Whose backpack it is. */
	steamId: string;
}

/**
 * What each class wears, from a GetPlayerItems answer. Status 15 (private
 * backpack) gives an answer with `private: true` and nothing worn; any other
 * status but 1, or a body that is not such an answer, throws a
 * PlayerItemsError. Taunts and other slots that are not worn are skipped,
 * and a class keeps the first item Steam lists for each position.
 */
export function fromPlayerItems(
	json: unknown,
	{ fetchedAt = new Date(), steamId }: FromPlayerItemsOptions
): Equipped {
	const parsed = answerSchema.safeParse(json);
	if (!parsed.success) {
		throw new PlayerItemsError(null);
	}
	const { items = [], status, statusDetail } = parsed.data.result;
	const classes = byClass(() => ({}));
	const answer = {
		classes,
		fetchedAt: fetchedAt.toISOString(),
		private: status === PLAYER_ITEMS_STATUS.private,
		steamId,
	};
	if (answer.private) {
		return answer;
	}
	if (status !== PLAYER_ITEMS_STATUS.ok) {
		throw new PlayerItemsError(status, statusDetail);
	}
	for (const raw of items) {
		// Most of a backpack is not equipped; skip it before parsing.
		const item =
			raw && typeof raw === "object" && "equipped" in raw
				? itemSchema.safeParse(raw)
				: null;
		if (!item?.success) {
			continue;
		}
		const worn = wornItemOf(item.data);
		for (const { class: classNumber, slot } of item.data.equipped) {
			const tfClass = TF_CLASS_BY_STEAM_NUMBER.get(classNumber);
			const position = LOADOUT_POSITION_BY_STEAM_SLOT.get(slot);
			if (tfClass && position && !classes[tfClass][position]) {
				classes[tfClass][position] = worn;
			}
		}
	}
	return { ...answer, classes: inLoadoutOrder(classes) };
}
