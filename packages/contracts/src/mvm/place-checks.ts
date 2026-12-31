// Spawn points a mission's map does not have (#919, #4959). A squad whose
// points are all missing never comes, and the wave waits for it without end.
// Only for maps whose names are listed (./map-spawns); another version of a map
// can have other ones.
import type { CheckFix } from "./check-fix";
import { childText, isKey } from "./keyvalues";
import type { Mission, MissionEntry, WaveSpawn } from "./mission";
import {
	type Check,
	checkAt,
	entryWhere,
	spawnWhere,
	type Where,
} from "./mission-checks";

/** Words the game itself has for where robots come from. */
const GAME_POINTS: ReadonlySet<string> = new Set([
	"ahead",
	"anywhere",
	"behind",
]);

const id = (name: string) => name.trim().toLowerCase();

/** The names of a map in a list of maps, each a line with spaces between. */
export function namesOn(
	map: string,
	lists: Readonly<Record<string, string>>
): ReadonlySet<string> | null {
	const line = Object.hasOwn(lists, id(map)) ? lists[id(map)] : undefined;
	const names = line?.toLowerCase().split(" ").filter(Boolean) ?? [];
	return names.length > 0 ? new Set(names) : null;
}

/** The names that are in none of these lists, each once. */
export function missingFrom(
	names: readonly string[],
	...known: readonly ReadonlySet<string>[]
): string[] {
	const missing = names
		.map((name) => name.trim())
		.filter((name) => name && !known.some((set) => set.has(id(name))));
	return [...new Set(missing)];
}

/** The points a mission with Rafmod makes itself. */
const madePoints = ({ extra }: Mission): ReadonlySet<string> =>
	new Set(
		extra.flatMap((node) =>
			isKey(node, "ExtraSpawnPoint") && typeof node.value !== "string"
				? [id(childText(node.value, "Name"))]
				: []
		)
	);

/** Rafmod can put any object in the map, a spawn point too. */
const canMakeMore = ({ extra }: Mission): boolean =>
	extra.some((node) => isKey(node, "PointTemplates"));

const ROBOT_POINT = /^(?:spawnbot|botspawn)/;
/** Points for one kind of robot, or for one moment of a mission. */
const SPECIAL_POINT =
	/alt|bomb|boss|buster|chaos|engineer|gate|giant|kill|mission|sniper|special|spy|survival|tank|timer/;

/** A point of the map that suits every robot. */
const usualPoint = (points: ReadonlySet<string>): string | undefined =>
	[...points]
		.filter((name) => ROBOT_POINT.test(name) && !SPECIAL_POINT.test(name))
		.sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0];

/** Whether the squad has a place to come from beside its own points. */
const comesElsewhere = ({ extra }: WaveSpawn): boolean =>
	extra.some((node) => isKey(node, "Template") || isKey(node, "Where"));

/** What is wrong with the spawn points of the squads and support missions. */
export function spawnPointChecks(
	mission: Mission,
	points: ReadonlySet<string> | null
): Check[] {
	if (!points) {
		return [];
	}
	const map = mission.map.trim();
	const made = madePoints(mission);
	const missing = ({
		spawner,
		where,
	}: Pick<MissionEntry | WaveSpawn, "spawner" | "where">): string[] =>
		spawner && spawner.kind !== "tank"
			? missingFrom(where, points, made, GAME_POINTS)
			: [];
	const warnings = (names: readonly string[], at: Where): Check[] =>
		names.map((name) =>
			checkAt(
				at,
				"warning",
				`${map} has no spawn point ${name}, so nobody comes from there`,
				// A support mission shows its checks above its settings.
				at.spawnId ? { field: "where" } : {}
			)
		);
	const point = usualPoint(points);
	const fix: CheckFix | undefined = point
		? { label: `Use ${point}`, on: "squad", patch: { where: [point] } }
		: undefined;
	const squadChecks = (spawn: WaveSpawn, at: Where): Check[] => {
		const names = missing(spawn);
		const all = new Set(spawn.where.map((name) => name.trim()).filter(Boolean));
		const neverComes =
			names.length > 0 &&
			names.length === all.size &&
			spawn.support === "off" &&
			!(comesElsewhere(spawn) || canMakeMore(mission));
		if (!neverComes) {
			return warnings(names, at);
		}
		const what =
			names.length === 1
				? `no spawn point ${names[0]}`
				: "none of these spawn points";
		return [
			checkAt(
				at,
				"error",
				`${map} has ${what}, so the squad never comes and the wave never ends`,
				{ field: "where", fix }
			),
		];
	};
	return [
		...mission.waves.flatMap((wave, w) =>
			wave.spawns.flatMap((spawn) =>
				squadChecks(spawn, spawnWhere(w, wave, spawn))
			)
		),
		...mission.missions.flatMap((entry, m) =>
			warnings(missing(entry), entryWhere(m, entry))
		),
	];
}
