// The weapons the robots of a mission carry (#4586), read from its .pop file
// as the game does: templates and `#base` files filled in, and only what
// counts. A robot with `EventChangeAttributes` takes everything from its first
// `Default` block, and a name TF2 does not know gives no item, so the robot
// keeps its class's stock weapon.
//
// Pure: the caller brings TF2's own weapons (`WeaponBook`), TF2's own robot
// templates and the files a mission names.
import { childText, isKey, type KvNode, parseKv } from "./keyvalues";
import {
	type BaseFiles,
	baseName,
	isShippedBase,
	mergeBases,
} from "./pop-bases";
import {
	allOf,
	type CarriedWeapon,
	carriedWeapons,
	kids,
	lastText,
	nameKey,
	type OwnWeapon,
	ownWeapons,
	type RobotClass,
	robotClass,
	type WeaponBook,
} from "./robot-loadout";

export interface MissionRobot {
	/** A Sentry Buster: it never drops its weapon. */
	buster: boolean;
	cls: RobotClass;
	giant: boolean;
	/** Empty when the mission gives it none: it is called what its class is. */
	name: string;
	/** Counted from 1; empty when the mission does not tie it to a wave. */
	waves: number[];
	weapons: CarriedWeapon[];
}

export interface MissionWeapons {
	/** `#base` files that are neither TF2's nor at hand. */
	missingBases: string[];
	/** Templates that no file has. */
	missingTemplates: string[];
	/** Items that are no weapon of TF2: hats, and names it does not know. */
	others: string[];
	robots: MissionRobot[];
}

export interface MissionSources {
	book: WeaponBook;
	/** The files a mission can name with `#base`, by `baseName`. */
	files: BaseFiles;
	/** TF2's own robot templates, by the file they are in. */
	shipped: ReadonlyMap<string, readonly KvNode[]>;
}

/** Templates of templates, and one that names itself. */
const MAX_DEPTH = 9;

/** Reads the robots of one mission. */
class MissionReader {
	readonly #book: WeaponBook;
	readonly #owns: ReadonlyMap<string, OwnWeapon>;
	readonly #templates = new Map<string, KvNode>();
	readonly missingTemplates = new Set<string>();
	readonly others = new Set<string>();
	readonly robots = new Map<string, MissionRobot>();

	constructor(
		nodes: readonly KvNode[],
		bases: readonly string[],
		{ book, shipped }: MissionSources
	) {
		this.#book = book;
		this.#owns = ownWeapons(nodes);
		const theirs = bases
			.filter(isShippedBase)
			.flatMap((base) => shipped.get(baseName(base)) ?? []);
		// Its own template goes before TF2's of the same name.
		for (const node of [
			...allOf(nodes, "templates").flatMap(kids),
			...theirs,
		]) {
			const key = nameKey(node.key);
			if (!this.#templates.has(key)) {
				this.#templates.set(key, node);
			}
		}
	}

	/** The template's settings first, so that the robot's own come last. */
	#flat(nodes: readonly KvNode[], depth = 0): KvNode[] {
		const name = childText(nodes, "template").trim();
		const own = nodes.filter((node) => !isKey(node, "template"));
		if (!name || depth > MAX_DEPTH) {
			return own;
		}
		const template = this.#templates.get(nameKey(name));
		if (!template) {
			this.missingTemplates.add(name);
			return own;
		}
		return [...this.#flat(kids(template), depth + 1), ...own];
	}

	readonly #itemOf = (name: string) => {
		const own = this.#owns.get(nameKey(name));
		const item = own?.item ?? name;
		const weapon = this.#book.get(nameKey(item));
		if (!weapon && item !== "") {
			this.others.add(item);
		}
		return weapon ? { own, weapon } : null;
	};

	/** The weapons it spawns with, then those it only gets later. */
	#weaponsOf(nodes: readonly KvNode[], cls: RobotClass) {
		const events = allOf(nodes, "eventchangeattributes").flatMap(kids);
		const first = events.find((event) => isKey(event, "default"));
		const body = first ? kids(first) : nodes;
		const weapons = carriedWeapons(body, cls, this.#book, this.#itemOf);
		const sameAs = ({ attributes, id, title }: CarriedWeapon) =>
			JSON.stringify([id, title, attributes]);
		const known = new Set(weapons.map(sameAs));
		const later = events
			.filter((event) => !isKey(event, "default"))
			.flatMap((event) =>
				carriedWeapons(kids(event), cls, this.#book, this.#itemOf)
			);
		for (const weapon of later) {
			if (!known.has(sameAs(weapon))) {
				known.add(sameAs(weapon));
				weapons.push({ ...weapon, use: "later" });
			}
		}
		const giant = allOf(body, "attributes").some(
			({ value }) => typeof value === "string" && nameKey(value) === "miniboss"
		);
		return { giant, weapons };
	}

	#robot(node: KvNode, waves: readonly number[], buster: boolean) {
		const nodes = this.#flat(kids(node));
		// Without a class it is no robot: some missions only show an icon.
		const cls = robotClass(lastText(nodes, "class"));
		if (!cls) {
			return;
		}
		const robot = {
			buster,
			cls,
			name: lastText(nodes, "name"),
			...this.#weaponsOf(nodes, cls),
		};
		const key = JSON.stringify(robot);
		const on = new Set([...(this.robots.get(key)?.waves ?? []), ...waves]);
		this.robots.set(key, { ...robot, waves: [...on].sort((a, b) => a - b) });
	}

	/** Every robot in these blocks, however deep: squads, random choices. */
	walk(nodes: readonly KvNode[], waves: readonly number[], buster = false) {
		for (const node of nodes) {
			if (isKey(node, "tfbot")) {
				this.#robot(node, waves, buster);
			} else if (Array.isArray(node.value)) {
				const isSpawn = isKey(node, "wavespawn");
				this.walk(isSpawn ? this.#flat(node.value) : node.value, waves, buster);
			}
		}
	}
}

/** The waves a `Mission` block runs in: Sentry Busters, Spies, Snipers. */
function supportWaves(nodes: readonly KvNode[], waves: number): number[] {
	const from = Number(childText(nodes, "beginatwave")) || 1;
	const run = Number(childText(nodes, "runforthismanywaves")) || waves;
	return Array.from({ length: waves }, (_, at) => at + 1).filter(
		(wave) => wave >= from && wave < from + run
	);
}

/** The robots of one .pop file with their weapons; null when it has no blocks. */
export function readMissionWeapons(
	source: string,
	sources: MissionSources
): MissionWeapons | null {
	const parsed = parseKv(source, { mend: true });
	const root = parsed.ok
		? parsed.file.nodes.find(({ value }) => Array.isArray(value))
		: undefined;
	if (!(parsed.ok && root)) {
		return null;
	}
	const { bases, missing, nodes } = mergeBases(
		kids(root),
		parsed.file.bases,
		sources.files
	);
	const reader = new MissionReader(nodes, bases, sources);
	const waves = allOf(nodes, "wave");
	for (const node of nodes) {
		if (isKey(node, "wave")) {
			reader.walk(kids(node), [waves.indexOf(node) + 1]);
		} else if (isKey(node, "mission")) {
			const goal = nameKey(childText(kids(node), "objective"));
			const on = supportWaves(kids(node), waves.length);
			reader.walk(kids(node), on, goal === "destroysentries");
		} else if (!isKey(node, "templates")) {
			reader.walk(kids(node), []);
		}
	}
	return {
		missingBases: missing,
		missingTemplates: [...reader.missingTemplates].sort(),
		others: [...reader.others].sort(),
		robots: [...reader.robots.values()],
	};
}
