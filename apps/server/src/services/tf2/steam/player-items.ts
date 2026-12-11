// The shape of Steam's IEconItems_440/GetPlayerItems/v1 answer, and the few
// fields of an item the site keeps. Items are read one by one, so one odd
// item cannot hide the rest of a backpack.

import { z } from "zod";

/** GetPlayerItems result statuses. */
export const PLAYER_ITEMS_STATUS = {
	invalidSteamId: 8,
	ok: 1,
	private: 15,
	unknownSteamId: 18,
} as const;

const attributeSchema = z.object({
	defindex: z.number().int(),
	/** The value read as a float; set for every attribute. */
	float_value: z.number().optional(),
	/** The raw value: a whole number, or text for string attributes. */
	value: z.union([z.number(), z.string()]).optional(),
});

/** One backpack item, cut down to what the site reads. Other fields are dropped. */
export const steamItemSchema = z.object({
	attributes: z.array(attributeSchema).optional(),
	custom_name: z.string().optional(),
	defindex: z.number().int().min(0),
	/** Where the item is equipped: TF2's class and loadout slot numbers. */
	equipped: z
		.array(z.object({ class: z.number(), slot: z.number() }))
		.optional(),
	flag_cannot_craft: z.boolean().optional(),
	flag_cannot_trade: z.boolean().optional(),
	/** The asset id. Steam sends a number; one too large to be exact is refused. */
	id: z.number().int().min(1),
	quality: z.number().int().min(0),
	style: z.number().int().min(0).optional(),
});
export type SteamItem = z.infer<typeof steamItemSchema>;

const answerSchema = z.object({
	result: z.object({
		items: z.array(z.unknown()).optional(),
		status: z.number(),
	}),
});

export type PlayerItemsAnswer =
	| { outcome: "ok"; items: SteamItem[]; totalItems: number }
	| { outcome: "private" | "unknown" }
	/** An error status Steam does not document, or not an answer at all (null). */
	| { outcome: "unreadable"; status: number | null };

/** Reads a GetPlayerItems answer; items that do not parse are counted, not kept. */
export function readPlayerItems(json: unknown): PlayerItemsAnswer {
	const parsed = answerSchema.safeParse(json);
	if (!parsed.success) {
		return { outcome: "unreadable", status: null };
	}
	const { items = [], status } = parsed.data.result;
	if (status === PLAYER_ITEMS_STATUS.private) {
		return { outcome: "private" };
	}
	if (
		status === PLAYER_ITEMS_STATUS.unknownSteamId ||
		status === PLAYER_ITEMS_STATUS.invalidSteamId
	) {
		return { outcome: "unknown" };
	}
	if (status !== PLAYER_ITEMS_STATUS.ok) {
		return { outcome: "unreadable", status };
	}
	const kept: SteamItem[] = [];
	for (const raw of items) {
		const item = steamItemSchema.safeParse(raw);
		if (item.success) {
			kept.push(item.data);
		}
	}
	return { items: kept, outcome: "ok", totalItems: items.length };
}

/** True when the item is equipped by at least one class. */
export function isEquipped(item: SteamItem): boolean {
	return (item.equipped?.length ?? 0) > 0;
}

/** The whole-number value of an attribute, or undefined when the item has none. */
export function attributeValue(
	item: SteamItem,
	defindex: number
): number | undefined {
	const found = item.attributes?.find((entry) => entry.defindex === defindex);
	if (!found) {
		return;
	}
	return typeof found.value === "number" ? found.value : undefined;
}

/** The float value of an attribute, rounded, or undefined when the item has none. */
export function attributeFloat(
	item: SteamItem,
	defindex: number
): number | undefined {
	const found = item.attributes?.find((entry) => entry.defindex === defindex);
	return found?.float_value === undefined
		? undefined
		: Math.round(found.float_value);
}

export function hasAttribute(item: SteamItem, defindex: number): boolean {
	return item.attributes?.some((entry) => entry.defindex === defindex) ?? false;
}
