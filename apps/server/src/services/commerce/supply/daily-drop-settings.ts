// Supply Store daily rotation: the settings staff edit (one row, defaults
// for anything not saved) and what the store shows about the rotation.
import type { SupplyPage } from "@hype/contracts/supply";
import {
	SUPPLY_DROP_DEFAULTS,
	SUPPLY_DROP_QUALITIES,
	type SupplyDropSettings,
	supplyDropSettingsSchema,
} from "@hype/contracts/supply-drop";
import { SUPPLY_DROP_SETTINGS_KEY, SupplyDropSettingsModel } from "@hype/db";

import { dayBounds, dayKey } from "../daily-sales-pick";
import type { ClientSession } from "../types";

type Loose = Record<string, unknown>;

const asObject = (value: unknown): Loose =>
	value && typeof value === "object" ? (value as Loose) : {};

/**
 * The keys of `defaults`, each from `saved` when it has one. A saved null
 * stays null (a rarity's gem floor: null = sells for credits).
 */
function known<T extends object>(defaults: T, saved: unknown): T {
	const source = asObject(saved);
	return Object.fromEntries(
		Object.entries(defaults).map(([key, value]) => [
			key,
			source[key] === undefined ? value : source[key],
		])
	) as T;
}

/**
 * `settings` with the deals shelf off. The site has one set of daily deals,
 * the shop's (../daily-sales), so a saved row that still has this shelf on
 * is read, and written, as off.
 */
export const withoutDeals = (
	settings: SupplyDropSettings
): SupplyDropSettings => ({
	...settings,
	deals: { ...settings.deals, enabled: false },
});

/**
 * Settings from a saved row: every field it lacks (a rarity or a deals
 * field added later) reads as the default. A row the contract refuses
 * reads as the defaults, so a bad write can never stop the rotation. The
 * deals shelf always reads as off (withoutDeals).
 */
export function mergeDropSettings(row: unknown): SupplyDropSettings {
	if (!row) {
		return SUPPLY_DROP_DEFAULTS;
	}
	const saved = asObject(row);
	const defaults = SUPPLY_DROP_DEFAULTS;
	const rarities = asObject(saved.rarities);
	const parsed = supplyDropSettingsSchema.safeParse({
		...known(
			{
				enabled: defaults.enabled,
				markupPercent: defaults.markupPercent,
				maxCount: defaults.maxCount,
				minCount: defaults.minCount,
				perPlayerLimit: defaults.perPlayerLimit,
			},
			saved
		),
		deals: known(defaults.deals, saved.deals),
		rarities: Object.fromEntries(
			SUPPLY_DROP_QUALITIES.map((q) => [
				q,
				known(defaults.rarities[q], rarities[q]),
			])
		),
	});
	return withoutDeals(parsed.success ? parsed.data : defaults);
}

/** Saved settings (see mergeDropSettings). */
export async function getDropSettings(
	session?: ClientSession | null
): Promise<SupplyDropSettings> {
	const row = await SupplyDropSettingsModel.findOne(
		{ key: SUPPLY_DROP_SETTINGS_KEY },
		null,
		{ session }
	).lean();
	return mergeDropSettings(row);
}

/** The next 00:00 UTC after `now`: when the next rotation starts. */
export const nextRotationAt = (now: Date): Date =>
	dayBounds(dayKey(now)).endsAt;

/** The store's `rotation`: which shelves are on; null when both are off. */
export async function rotationInfo(now: Date): Promise<SupplyPage["rotation"]> {
	const settings = await getDropSettings();
	if (!(settings.enabled || settings.deals.enabled)) {
		return null;
	}
	return {
		deals: settings.deals.enabled,
		drop: settings.enabled,
		nextAt: nextRotationAt(now).toISOString(),
	};
}
