// Robot groups of a mission that TF2 can never send. The game says nothing about them: the wave waits for ever, or
// its robots and their money are missing (titantf/titan#2930, #2931, #4194).
import { type PopNode, parsePopfile } from "./mvm-assets";

/** Robots that fit on a server, when the mission sets no `RobotLimit` of its own. */
const ROBOT_LIMIT = 22;
const SPAWNERS = new Set(["tfbot", "squad", "mob", "randomchoice", "tank"]);

const setting = (nodes: PopNode[], key: string): string | undefined =>
	nodes.find((node) => node.key.toLowerCase() === key && !node.children)?.value;

function amount(nodes: PopNode[], key: string, otherwise: number): number {
	const value = Number.parseInt(setting(nodes, key) ?? "", 10);
	return Number.isNaN(value) ? otherwise : value;
}

function groupFaults(group: PopNode[], limit: number): string[] {
	const spawners = group.filter(
		(node) => node.children && SPAWNERS.has(node.key.toLowerCase())
	);
	const spawner = spawners.at(-1);
	const total = amount(group, "totalcount", 0);
	const atOnce = amount(group, "spawncount", 1);
	const paid = amount(group, "totalcurrency", 0) > 0;
	const support = setting(group, "support") !== undefined;
	// Unpaid support groups and groups of 0 are there for their picture in the wave list.
	if (!(spawner && total && atOnce) || (support && !paid)) {
		return [];
	}
	const faults: string[] = [];
	// The game keeps the last robot that a group names. Several of the same kind side by side lose nothing.
	const kept = JSON.stringify(spawner);
	if (spawners.some((node) => JSON.stringify(node) !== kept)) {
		faults.push(
			`names ${spawners.length} robots without Squad or RandomChoice, so only the last one comes`
		);
	}
	const active = amount(group, "maxactive", 999);
	if (atOnce > active) {
		faults.push(`SpawnCount ${atOnce} is over its MaxActive ${active}`);
	}
	if (atOnce > limit) {
		faults.push(`SpawnCount ${atOnce} is over the robot limit ${limit}`);
	}
	// Only a tank that stands alone in its group finds its own way in; one in a Squad needs a place too.
	const alone = spawner.key.toLowerCase() === "tank";
	if (paid && !alone && setting(group, "where") === undefined) {
		faults.push("no Where, so it has no place to come in");
	}
	return faults;
}

/** What stops groups of this popfile from coming, one line each, such as `wave 4, red: SpawnCount 3 is over …`. */
export function groupsThatNeverCome(text: string): string[] {
	const faults: string[] = [];
	for (const { children: mission } of parsePopfile(text)) {
		if (!mission) {
			continue;
		}
		const limit = amount(mission, "robotlimit", ROBOT_LIMIT);
		let wave = 0;
		for (const { children: groups, key } of mission) {
			if (key.toLowerCase() !== "wave" || !groups) {
				continue;
			}
			wave += 1;
			for (const group of groups) {
				if (group.key.toLowerCase() !== "wavespawn" || !group.children) {
					continue;
				}
				const name = setting(group.children, "name") ?? "no name";
				for (const fault of groupFaults(group.children, limit)) {
					faults.push(`wave ${wave}, ${name}: ${fault}`);
				}
			}
		}
	}
	return faults;
}
