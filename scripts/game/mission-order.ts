// Groups of a wave that lose their start to the order of the file (titantf/titan#4510, #4511). TF2 walks the groups
// from top to bottom and leaves a waiting one out when it asks whether all are done. So when the last awaited robot
// dies and the waiting group stands above it, the wave is won in that tick and the waiting group never comes. A
// support group that has not started by the end of the wave is closed without its credits.
import { type PopNode, parsePopfile } from "./mvm-assets";

interface Group {
	count: number;
	credits: number;
	/** The group whose robots must be dead first. */
	dead: string;
	name: string;
	/** The group whose robots must have come first. */
	spawned: string;
	support: boolean;
}

function readGroup(nodes: PopNode[]): Group {
	// The last line of a kind counts.
	const lines = nodes.filter((node) => !node.children);
	const value = (key: string) =>
		lines.findLast((node) => node.key.toLowerCase() === key)?.value;
	const text = (key: string) => value(key)?.toLowerCase() ?? "";
	const amount = (key: string) => Number.parseInt(value(key) ?? "", 10) || 0;
	return {
		count: amount("totalcount"),
		credits: amount("totalcurrency"),
		dead: text("waitforalldead"),
		name: text("name"),
		spawned: text("waitforallspawned"),
		support: value("support") !== undefined,
	};
}

/** The groups of this name and all that must be dead before they come. */
function deadWith(groups: Group[], name: string): Set<Group> {
	const dead = new Set(groups.filter((group) => group.name === name));
	// A Set also visits what is added on the way.
	for (const { dead: before } of dead) {
		for (const group of groups) {
			if (before && group.name === before) {
				dead.add(group);
			}
		}
	}
	return dead;
}

/** The group and all that wait for it, directly or through others. */
function heldBy(groups: Group[], first: Group): Set<Group> {
	const held = new Set([first]);
	for (const { name } of held) {
		for (const group of groups) {
			if (name && (group.dead === name || group.spawned === name)) {
				held.add(group);
			}
		}
	}
	return held;
}

/** What keeps the credits of a support group from ever coming. */
function supportFault(groups: Group[], group: Group): string | null {
	const dead = deadWith(groups, group.dead);
	if (!group.credits || dead.size === 0) {
		return null;
	}
	if (group.name === group.dead) {
		return "has credits but waits for itself";
	}
	const held = heldBy(groups, group);
	// Some missions end a wave with a group of 0 robots that waits for the support group: that keeps the wave open.
	const over = groups.every(
		(other) =>
			other.support ||
			dead.has(other) ||
			(other.count === 0 && !held.has(other))
	);
	return over
		? `has credits but the wave is over when ${group.dead} is dead`
		: null;
}

function orderFault(groups: Group[], group: Group): string | null {
	if (!group.dead) {
		return null;
	}
	if (group.support) {
		return supportFault(groups, group);
	}
	const below = groups
		.slice(groups.indexOf(group) + 1)
		.some(({ name }) => name === group.dead);
	if (!below || group.name === group.dead) {
		return null;
	}
	const dead = deadWith(groups, group.dead);
	const held = heldBy(groups, group);
	// A group that may still be alive or on its way keeps the wave open, so the waiting group starts one tick later.
	const open = groups.some(
		(other) =>
			!(dead.has(other) || held.has(other)) &&
			(other.support || other.count > 0)
	);
	return open
		? null
		: `stands above ${group.dead}, so the wave ends without it`;
}

/** The groups of a popfile that miss their start, one line each, such as `wave 1, red: stands above blue, …`. */
export function groupsThatMissTheirStart(text: string): string[] {
	const blocks = (nodes: PopNode[], key: string) =>
		nodes.flatMap(({ children, key: own }) =>
			children && own.toLowerCase() === key ? [children] : []
		);
	return parsePopfile(text)
		.flatMap((mission) => blocks(mission.children ?? [], "wave"))
		.flatMap((wave, index) => {
			const groups = blocks(wave, "wavespawn").map(readGroup);
			return groups.flatMap((group) => {
				const fault = orderFault(groups, group);
				return fault
					? [`wave ${index + 1}, ${group.name || "no name"}: ${fault}`]
					: [];
			});
		});
}
