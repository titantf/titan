// The tabs of a squad's, a support mission's or a template's settings (#1951):
// which ones there are for what it sends, and on which one a check belongs.

import type { CheckField } from "@hype/contracts/mvm/check-fix";

import type { Spawner } from "./mission";
import type { Check } from "./mission-checks";
import { isGroup, partsOf, type Single } from "./squad";

/** "squad" is what is set around the robots: how many, where and when. */
export type SettingsTab =
	"advanced" | "cosmetics" | "items" | "robot" | "squad";

export interface TabInfo {
	label: string;
	tab: SettingsTab;
}

/** Every robot and tank it sends, groups inside groups too. */
const kindsIn = (spawner: Spawner | null): Single["kind"][] => {
	if (!spawner) {
		return [];
	}
	return spawner.kind === "raw"
		? partsOf(spawner).flatMap(({ robot }) => kindsIn(robot))
		: [spawner.kind];
};

function robotLabel(kinds: readonly Single["kind"][]): string {
	if (kinds.length > 1) {
		return "Robots";
	}
	return kinds[0] === "tank" ? "Tank" : "Robot";
}

/**
 * The tabs for what `spawner` sends. `own` names the tab with the settings of
 * the block around it, and says whether that block has advanced ones too.
 */
export function tabsOf(
	spawner: Spawner | null,
	own?: { advanced: boolean; label: string }
): TabInfo[] {
	const kinds = kindsIn(spawner);
	const tabs: TabInfo[] = [{ label: robotLabel(kinds), tab: "robot" }];
	if (kinds.includes("bot")) {
		tabs.push({ label: "Items", tab: "items" });
		tabs.push({ label: "Cosmetics", tab: "cosmetics" });
	}
	if (own) {
		tabs.push({ label: own.label, tab: "squad" });
	}
	const isSet = spawner?.kind === "raw" && isGroup(spawner);
	if (own?.advanced || kinds.length > 0 || isSet) {
		tabs.push({ label: "Advanced", tab: "advanced" });
	}
	return tabs;
}

const FIELD_TABS: Readonly<Record<CheckField, SettingsTab>> = {
	extra: "advanced",
	health: "robot",
	map: "robot",
	maxActive: "squad",
	scale: "robot",
	spawnCount: "squad",
	spawner: "robot",
	totalCount: "squad",
	totalCurrency: "squad",
	turns: "squad",
	waitBeforeStarting: "squad",
	waitBetweenSpawns: "squad",
	waits: "squad",
	waves: "robot",
	where: "squad",
};

/** The tab with the setting a check is about. */
export const tabOfCheck = ({ field }: Pick<Check, "field">): SettingsTab =>
	field ? FIELD_TABS[field] : "robot";
