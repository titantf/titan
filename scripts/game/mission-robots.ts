// Robot settings that the game reads and then drops without a word: the robot still comes, but under another
// robot's name, at the wrong size or with the weapon of its class instead of its own.
//
// - `ItemAttributes` only count for an item the robot holds, named by `ItemName`. TF2 has a pistol of its own
//   for the Scout, and an `Upgradeable` weapon is another item than the plain one.
// - A robot with an `EventChangeAttributes` block takes everything from its first `Default` block. An item or
//   `Attributes` beside the block is never read.
// - Only `Attributes MiniBoss` (or `Scale`) makes a giant. Until 2012 its health did, so old missions lack it.
import { type PopNode, parsePopfile } from "./mvm-assets";

/** Every `Class` a mission may name, and what TF2 calls it. The game reads only the start of the word. */
const CLASSES: Record<string, string> = {
	demo: "demoman",
	demoman: "demoman",
	engineer: "engineer",
	heavy: "heavy",
	heavyweapons: "heavy",
	medic: "medic",
	pyro: "pyro",
	scout: "scout",
	sniper: "sniper",
	soldier: "soldier",
	spy: "spy",
};
/** No class spawns with one of these, so settings for it need an `Item` of that name on the robot. */
const NEEDS_ITEM = new Set([
	"fists of steel",
	"gloves of running urgently",
	"tf_weapon_shotgun",
	"the liberty launcher",
	"the splendid screen",
]);
const UPGRADEABLE = "upgradeable ";
const GIANT = /^giant\b\s*/iu;
/** Hats that authors left beside the event block. The robot comes without them, which nobody notices. */
const LOST_HATS = new Set([
	"bedouin bandana",
	"bombard brigadier",
	"bonk boy",
	"captain space mann",
	"flak jack",
	"pugilist's protector",
	"shoestring budget",
	"steel pipes",
	"sucker slug",
	"the accursed apparition",
	"the alien cranium",
	"the biomech backpack",
	"the freedom feathers",
	"the man in slacks",
	"the milkman",
	"the sub zero suit",
	"weight room warmer",
]);

const all = (node: PopNode, key: string) =>
	(node.children ?? []).filter((child) => child.key.toLowerCase() === key);
/** The values of a key that may be there more than once, in lower case. */
const values = (node: PopNode, key: string) =>
	all(node, key).flatMap((entry) =>
		entry.value === undefined ? [] : [entry.value.trim().toLowerCase()]
	);
const value = (node: PopNode, key: string) => values(node, key)[0] ?? "";
/** The first `Class` or `Name` as it is written. */
const written = (node: PopNode, key: string) => all(node, key)[0]?.value ?? "";

/** What is wrong with one list of item or robot attributes. */
function attributeFaults(node: PopNode): string[] {
	const faults: string[] = [];
	const key = node.key.toLowerCase();
	if (key !== "itemattributes" && key !== "characterattributes") {
		return faults;
	}
	for (const child of node.children ?? []) {
		if (child.key !== child.key.trim()) {
			faults.push(`"${child.key}" has a space too many`);
		}
		if (child.value === "") {
			faults.push(`${child.key} is empty`);
		}
	}
	if (key === "itemattributes") {
		for (const child of [...all(node, "item"), ...all(node, "name")]) {
			faults.push(`${child.key} ${child.value} inside ItemAttributes`);
		}
	}
	return faults;
}

/** Items and size beside an event block that its first `Default` does not have. */
function lostBesideEvents(node: PopNode): string[] {
	const first = all(node, "eventchangeattributes")
		.flatMap((events) => all(events, "default"))
		.at(0);
	if (!first) {
		return [];
	}
	const kept = new Set(values(first, "item"));
	const lost = values(node, "item")
		.filter((item) => !(kept.has(item) || LOST_HATS.has(item)))
		.map((item) => `Item ${item} beside EventChangeAttributes`);
	const giant = (body: PopNode) =>
		values(body, "attributes").includes("miniboss");
	if (giant(node) && !giant(first)) {
		lost.push("Attributes MiniBoss beside EventChangeAttributes");
	}
	return lost;
}

/** Settings for an item that the robot does not hold. */
function weaponFaults(body: PopNode, className: string): string[] {
	const held = new Set(values(body, "item"));
	return all(body, "itemattributes")
		.map((settings) => value(settings, "itemname"))
		.filter(
			(item) =>
				!held.has(item) &&
				(NEEDS_ITEM.has(item) ||
					item.startsWith(UPGRADEABLE) ||
					(item === "tf_weapon_pistol" && className === "scout"))
		)
		.map((item) => `settings for ${item}, which it does not hold`);
}

/** What is wrong with a robot that is written out here, not taken from a template. */
function robotFaults(node: PopNode): string[] {
	const className = CLASSES[value(node, "class")];
	const name = value(node, "name");
	if (!className) {
		// Without a name the robot is called what its class line says.
		return name ? [] : [`no name and Class ${written(node, "class")}`];
	}
	const bodies = [
		node,
		...all(node, "eventchangeattributes").flatMap(
			(events) => events.children ?? []
		),
	];
	if (all(node, "template").length > 0) {
		return [];
	}
	const faults = bodies.flatMap((body) => weaponFaults(body, className));
	const other = CLASSES[name.replace(GIANT, "")];
	if (other && other !== className) {
		faults.push(`a ${className} with the name of another class`);
	}
	const giantSteps = bodies
		.flatMap((body) => all(body, "characterattributes"))
		.some((list) => all(list, "override footstep sound set").length > 0);
	const giantSize =
		all(node, "scale").length > 0 ||
		bodies.some((body) => values(body, "attributes").includes("miniboss"));
	if (GIANT.test(name) && giantSteps && !giantSize) {
		faults.push("a giant without Attributes MiniBoss");
	}
	return faults;
}

/** Every robot setting of a popfile that the game drops, as `<robot>: <what>`. */
export function lostRobotSettings(text: string): string[] {
	const visit = (node: PopNode, robot: string): string[] => {
		if (!node.children) {
			return [];
		}
		const isRobot =
			all(node, "class").length > 0 ||
			all(node, "eventchangeattributes").length > 0;
		const label = isRobot ? written(node, "name") || node.key : robot;
		const found = [
			...attributeFaults(node),
			...lostBesideEvents(node),
			...(all(node, "class").length > 0 ? robotFaults(node) : []),
		].map((fault) => `${label}: ${fault}`);
		return [...found, ...node.children.flatMap((child) => visit(child, label))];
	};
	return parsePopfile(text).flatMap((node) => visit(node, node.key));
}
