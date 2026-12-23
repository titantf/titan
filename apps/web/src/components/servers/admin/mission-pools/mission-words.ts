// How a mission is described to staff, and what the "Add missions" filters
// pick. Pure; tests: mission-words.test.ts.
import {
	MISSION_TIER_LABELS,
	MISSION_TIERS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";
import {
	type ListedMission,
	MISSION_SOURCES,
	MISSION_WEIGHT_MAX,
	type MissionPoolPlaces,
	type MissionSource,
	type MissionTargetRow,
} from "@hype/contracts/staff-mission-pools";

type Facts = Pick<
	ListedMission,
	"maker" | "makerId" | "needsRafmod" | "source" | "tier" | "waves"
>;

const SOURCE_LABELS: Record<MissionSource, string> = {
	archive: "Old servers",
	maker: "Players",
	repo: "Titan",
	stock: "TF2",
	upload: "Uploaded by staff",
};

/** Who made it: a player, or where the mission comes from. */
export const madeBy = ({ maker, source }: Pick<Facts, "maker" | "source">) =>
	maker ? `by ${maker}` : SOURCE_LABELS[source];

/** "Expert, 7 waves, by Ann, needs rafmod". */
export const missionDetail = (mission: Facts): string =>
	[
		MISSION_TIER_LABELS[mission.tier],
		mission.waves > 0
			? `${mission.waves} ${mission.waves === 1 ? "wave" : "waves"}`
			: "",
		madeBy(mission),
		mission.needsRafmod ? "needs rafmod" : "",
	]
		.filter(Boolean)
		.join(", ");

/** Everything of a mission that a search reads. */
export const missionText = (
	mission: Facts & Pick<ListedMission, "label" | "map" | "name">
): string =>
	`${mission.map} ${mission.name} ${mission.label} ${missionDetail(mission)}`;

/** "2×": how often the random pick takes a mission, against 1×. */
export const weightLabel = (weight: number): string => `${weight}×`;

export const WEIGHT_OPTIONS = Array.from(
	{ length: MISSION_WEIGHT_MAX },
	(_, at) => ({ label: weightLabel(at + 1), value: String(at + 1) })
);

/** The filter that lets everything through. */
export const ANY = "any";
export type TierChoice = MissionTier | typeof ANY;

export const TIER_OPTIONS: { label: string; value: TierChoice }[] = [
	{ label: "Any difficulty", value: ANY },
	...MISSION_TIERS.map((tier) => ({
		label: MISSION_TIER_LABELS[tier],
		value: tier,
	})),
];

const SOURCE = "source ";
const MAKER = "maker ";

/** "Made by": where missions come from, then every player who made one. */
export function makerOptions(missions: readonly ListedMission[]) {
	const sources = new Set(missions.map((mission) => mission.source));
	const makers = new Map(
		missions.flatMap(({ maker, makerId }) =>
			maker && makerId ? [[makerId, maker] as const] : []
		)
	);
	const players = [...makers]
		.map(([id, name]) => ({ label: name, value: `${MAKER}${id}` }))
		.sort((a, b) => a.label.localeCompare(b.label));
	return [
		{ label: "Made by anyone", value: ANY },
		...MISSION_SOURCES.filter((source) => sources.has(source)).map(
			(source) => ({
				label: SOURCE_LABELS[source],
				value: `${SOURCE}${source}`,
			})
		),
		...(players.length > 0 ? [{ label: "Player", options: players }] : []),
	];
}

/** Whether a mission passes the difficulty and "Made by" filters. */
export const passes = (
	{ makerId, source, tier }: Pick<ListedMission, "makerId" | "source" | "tier">,
	choice: { maker: string; tier: TierChoice }
): boolean =>
	(choice.tier === ANY || choice.tier === tier) &&
	[ANY, `${SOURCE}${source}`, `${MAKER}${makerId}`].includes(choice.maker);

/** Whether a pool plays on this place. */
export const playsOn = (
	pool: MissionPoolPlaces,
	{ target }: MissionTargetRow
): boolean => {
	if (target.scope === "template") {
		return pool.templateIds.includes(target.templateId);
	}
	return target.scope === "server"
		? pool.serverIds.includes(target.serverId)
		: pool.forAll;
};

export const placeName = ({ name, target }: MissionTargetRow): string =>
	target.scope === "template" ? `Template ${name}` : name;

/** Most place names in one line; the rest is a number. */
const NAMED = 3;

/** "All servers, Template MvM and 2 more"; null when it plays nowhere. */
export function placesText(
	pool: MissionPoolPlaces,
	targets: readonly MissionTargetRow[]
): string | null {
	const names = targets.filter((row) => playsOn(pool, row)).map(placeName);
	if (names.length === 0) {
		return null;
	}
	return names.length > NAMED
		? `${names.slice(0, NAMED).join(", ")} and ${names.length - NAMED} more`
		: names.join(", ");
}
