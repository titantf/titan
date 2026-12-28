// Plays the waves of a mission on paper, by the game's own rules for robot groups (Valve's tf_populators.cpp). It finds
// waves that wait for ever because support robots hold every robot place (#4435, #4570), and waves that end while
// groups still wait for their turn (#4569). It knows no map and no fight: a robot lives LIFE to twice LIFE seconds.
import { type PopNode, parsePopfile } from "./mvm-assets";

/** Robots that fit on a server, when the mission sets no `RobotLimit` of its own. */
const ROBOT_LIMIT = 22;
/** Robots alive in one group, when it sets no `MaxActive`. */
const MAX_ACTIVE = 999;
const SPAWNERS = new Set(["tfbot", "squad", "mob", "randomchoice", "tank"]);

/** Seconds that a robot lives at least. */
const LIFE = 12;
/** Seconds that a dead robot keeps its place. */
const CORPSE = 5;
/** Seconds before a group that found no place tries again. */
const RETRY = 1;
/** With nobody left to die, no new robot for this many seconds means that none will come. */
const STUCK = 1200;
/** No wave should take this many seconds. */
const TOO_LONG = 3600;

/** What a group does now, in the order it goes through. */
const WAITS = 0;
const STARTS = 1;
const SENDS = 2;
const ALL_SENT = 3;
const ALL_DEAD = 4;

export interface WaveFault {
	end: "ends early" | "hangs";
	/** Nobody kills the support robots that come back for ever. */
	supportLives: boolean;
	wave: number;
}

/** What one spawn brings: `robots` need a place, `all` counts tanks too. */
interface Size {
	all: number;
	robots: number;
}

interface Group {
	/** The gap starts when the last robot is dead (`WaitBetweenSpawnsAfterDeath`). */
	afterDeath: boolean;
	alive: number;
	atOnce: number;
	before: number;
	/** Robot places it holds for robots that have not come yet. */
	booked: number;
	came: number;
	/** Support that comes back until the wave is over. */
	endless: boolean;
	gap: number;
	maxActive: number;
	name: string;
	/** The second in which it may go on. */
	next: number;
	/** Has a place to come in. */
	placed: boolean;
	/** Its robots came, and the gap after their death has not started. */
	resting: boolean;
	size: Size;
	spawner?: PopNode;
	state: number;
	support: boolean;
	total: number;
	waitsForDead: Group[];
	waitsForSent: Group[];
}

interface Death {
	at: number;
	group: Group;
	/** A tank holds no robot place. */
	robot: boolean;
}

interface Field {
	booked: number;
	/** The seconds in which dead robots give their place back. */
	corpses: number[];
	deaths: Death[];
	kills: number;
	lastCame: number;
	limit: number;
	now: number;
	/** Robots that hold a place, dead ones too. */
	robots: number;
	supportLives: boolean;
}

/** The last value of a key counts, as in the game. */
const setting = (nodes: PopNode[], key: string): string | undefined =>
	nodes.findLast((node) => node.key.toLowerCase() === key && !node.children)
		?.value;

function amount(nodes: PopNode[], key: string, otherwise: number): number {
	const value = Number.parseFloat(setting(nodes, key) ?? "");
	return Number.isNaN(value) ? otherwise : value;
}

const spawnersOf = (nodes: PopNode[]): PopNode[] =>
	nodes.filter((node) => node.children && SPAWNERS.has(node.key.toLowerCase()));

const isTank = (spawner?: PopNode): boolean =>
	spawner?.key.toLowerCase() === "tank";

function sizeOf(spawner?: PopNode): Size {
	if (!spawner) {
		return { all: 0, robots: 0 };
	}
	if (isTank(spawner)) {
		return { all: 1, robots: 0 };
	}
	const kind = spawner.key.toLowerCase();
	if (kind === "tfbot") {
		return { all: 1, robots: 1 };
	}
	const nodes = spawner.children ?? [];
	const parts = spawnersOf(nodes).map(sizeOf);
	if (kind === "mob") {
		const count = amount(nodes, "count", 0);
		const each = parts.at(-1) ?? { all: 0, robots: 0 };
		return { all: count * each.all, robots: count * each.robots };
	}
	if (kind === "randomchoice") {
		return parts.reduce(
			(most, part) => (part.robots > most.robots ? part : most),
			parts[0] ?? { all: 0, robots: 0 }
		);
	}
	return {
		all: parts.reduce((sum, part) => sum + part.all, 0),
		robots: parts.reduce((sum, part) => sum + part.robots, 0),
	};
}

function toGroup(nodes: PopNode[]): Group {
	const spawner = spawnersOf(nodes).at(-1);
	const size = sizeOf(spawner);
	const support = setting(nodes, "support");
	const between = amount(nodes, "waitbetweenspawns", 0);
	const afterDeath =
		between === 0 &&
		setting(nodes, "waitbetweenspawnsafterdeath") !== undefined;
	return {
		afterDeath,
		alive: 0,
		atOnce: amount(nodes, "spawncount", 1),
		before: amount(nodes, "waitbeforestarting", 0),
		booked: 0,
		came: 0,
		endless: support !== undefined && support.toLowerCase() !== "limited",
		gap: afterDeath ? amount(nodes, "waitbetweenspawnsafterdeath", 0) : between,
		maxActive: amount(nodes, "maxactive", MAX_ACTIVE),
		name: (setting(nodes, "name") ?? "").toLowerCase(),
		next: 0,
		placed:
			size.robots === 0 ||
			setting(nodes, "where") !== undefined ||
			setting(nodes, "closestpoint") !== undefined,
		resting: false,
		size,
		spawner,
		state: WAITS,
		support: support !== undefined,
		total: amount(nodes, "totalcount", 0),
		waitsForDead: [],
		waitsForSent: [],
	};
}

function toGroups(wave: PopNode[]): Group[] {
	const blocks = wave
		.filter((node) => node.key.toLowerCase() === "wavespawn")
		.flatMap(({ children }) => (children ? [children] : []));
	const groups = blocks.map(toGroup);
	const named = (name?: string): Group[] =>
		name ? groups.filter((group) => group.name === name.toLowerCase()) : [];
	for (const [index, group] of groups.entries()) {
		const nodes = blocks[index] ?? [];
		group.waitsForDead = named(setting(nodes, "waitforalldead"));
		group.waitsForSent = named(setting(nodes, "waitforallspawned"));
	}
	return groups;
}

/** Holds places for the next `SpawnCount` robots. Without them the group sends nobody. */
function hasBooked(group: Group, field: Field): boolean {
	if (group.booked > 0) {
		return true;
	}
	if (
		group.maxActive - group.alive < group.atOnce ||
		field.robots + field.booked + group.atOnce > field.limit
	) {
		return false;
	}
	group.booked = group.atOnce;
	field.booked += group.atOnce;
	return true;
}

function spawn(group: Group, field: Field): void {
	const { all, robots } = group.size;
	group.resting = !isTank(group.spawner);
	group.came += all;
	group.alive += all;
	field.robots += robots;
	field.lastCame = field.now;
	const used = Math.min(all, group.booked);
	group.booked -= used;
	field.booked -= used;
	if (!(group.endless && field.supportLives)) {
		for (let i = 0; i < all; i += 1) {
			field.kills += 1;
			// Spread out, and the same on every run.
			const life = LIFE * (1 + ((field.kills * 7919) % 100) / 100);
			field.deaths.push({ at: field.now + life, group, robot: i < robots });
		}
	}
	if (!group.endless && group.came >= group.total) {
		group.state = ALL_SENT;
	} else if (group.booked <= 0 && !group.afterDeath) {
		group.next = field.now + group.gap;
	}
}

/** One look at a group that sends robots. True when something changed. */
function send(group: Group, field: Field): boolean {
	if (field.now < group.next) {
		return false;
	}
	if (!group.spawner) {
		group.state = ALL_DEAD;
		return true;
	}
	if (group.afterDeath && group.alive > 0) {
		return false;
	}
	if (group.afterDeath && group.resting) {
		group.resting = false;
		group.next = field.now + group.gap;
		return true;
	}
	if (
		group.alive >= group.maxActive ||
		!hasBooked(group, field) ||
		!group.placed
	) {
		return false;
	}
	if (group.size.all === 0 || field.robots + group.size.robots > field.limit) {
		group.next = field.now + RETRY;
		return true;
	}
	spawn(group, field);
	return true;
}

/** One look at a group. True when something changed. */
function update(group: Group, field: Field): boolean {
	if (group.state === WAITS) {
		group.state = STARTS;
		group.next = field.now + group.before;
		// The game forgets every booked place here.
		field.booked = 0;
		return true;
	}
	if (group.state === SENDS) {
		return send(group, field);
	}
	if (group.state === STARTS ? field.now < group.next : group.alive > 0) {
		return false;
	}
	group.state = group.state === STARTS ? SENDS : ALL_DEAD;
	return true;
}

const mayGoOn = (group: Group): boolean =>
	group.waitsForSent.every((other) => other.state >= ALL_SENT) &&
	group.waitsForDead.every((other) => other.state === ALL_DEAD);

const endOf = (groups: Group[]): "ends" | "ends early" =>
	groups.some((group) => group.state < ALL_DEAD && !group.endless)
		? "ends early"
		: "ends";

/** Looks at all groups, in file order, until nothing changes. Says how the wave ended, if it did. */
function settle(
	groups: Group[],
	field: Field
): "ends" | "ends early" | undefined {
	let changed = true;
	while (changed) {
		changed = false;
		// A group whose wait is not over does not count here, so the wave can end without it.
		let over = true;
		for (const group of groups) {
			if (group.state === ALL_DEAD || !mayGoOn(group)) {
				continue;
			}
			changed = update(group, field) || changed;
			over = over && group.state >= ALL_DEAD;
		}
		if (over) {
			return endOf(groups);
		}
		if (groups.every((group) => group.support || group.state === ALL_DEAD)) {
			return "ends";
		}
	}
}

/** Lets robots die whose time has come, and takes away the dead ones. */
function clear(field: Field): void {
	const staying = field.corpses.filter((at) => at > field.now);
	field.robots -= field.corpses.length - staying.length;
	field.corpses = staying;
	for (const { at, group, robot } of field.deaths) {
		if (at > field.now) {
			continue;
		}
		group.alive -= 1;
		if (robot) {
			field.corpses.push(at + CORPSE);
		}
	}
	field.deaths = field.deaths.filter(({ at }) => at > field.now);
}

/** The seconds, after now, in which something can happen. */
function comingUp(groups: Group[], field: Field): number[] {
	const starts = groups
		.filter(({ state }) => state === STARTS || state === SENDS)
		.map(({ next }) => next)
		.filter((next) => next > field.now);
	return [...starts, ...field.deaths.map(({ at }) => at), ...field.corpses];
}

function playWave(
	wave: PopNode[],
	limit: number,
	supportLives: boolean
): "ends" | WaveFault["end"] {
	const groups = toGroups(wave);
	const field: Field = {
		booked: 0,
		corpses: [],
		deaths: [],
		kills: 0,
		lastCame: 0,
		limit,
		now: 0,
		robots: 0,
		supportLives,
	};
	while (field.now < TOO_LONG) {
		const end = settle(groups, field);
		if (end) {
			return end;
		}
		const times = comingUp(groups, field);
		const nobodyDies = field.deaths.length + field.corpses.length === 0;
		if (
			times.length === 0 ||
			(nobodyDies && field.now - field.lastCame > STUCK)
		) {
			return "hangs";
		}
		field.now = Math.min(...times);
		clear(field);
	}
	return "hangs";
}

/** Plays each wave twice, with support robots that nobody kills and with ones that die. Names the waves that go wrong. */
export function wavesThatGoWrong(text: string): WaveFault[] {
	const faults: WaveFault[] = [];
	for (const { children: mission } of parsePopfile(text)) {
		if (!mission) {
			continue;
		}
		const limit = amount(mission, "robotlimit", ROBOT_LIMIT);
		const waves = mission
			.filter((node) => node.key.toLowerCase() === "wave")
			.flatMap(({ children }) => (children ? [children] : []));
		for (const [index, wave] of waves.entries()) {
			for (const supportLives of [true, false]) {
				const end = playWave(wave, limit, supportLives);
				if (end !== "ends") {
					faults.push({ end, supportLives, wave: index + 1 });
				}
			}
		}
	}
	return faults;
}
