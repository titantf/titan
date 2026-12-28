// TF2's own robot templates (robot_standard.pop and its two sisters), cut down
// to what decides a robot's weapons (#4586). Written to a file by
// `bun run game:robot-weapons`, since TF2's own files are not in the repo.
import { block, type KvNode, writeKv } from "./keyvalues";
import { nameKey } from "./robot-loadout";

/** A `KvNode` in short: `[key, value]`, the value a word or more of these. */
type ShortNode = [key: string, value: string | ShortNode[]];

/** The templates of each file. */
export type TemplateRows = Readonly<Record<string, readonly ShortNode[]>>;

/** What says which weapon it holds and what the mission sets on it. */
const KEPT: ReadonlySet<string> = new Set([
	"attributes",
	"class",
	"eventchangeattributes",
	"item",
	"itemattributes",
	"name",
	"stripitemslot",
	"template",
	"weaponrestrictions",
]);

function shortNode({ key, value }: KvNode): ShortNode {
	return [key, Array.isArray(value) ? value.map(shortNode) : value];
}

const longNode = ([key, value]: ShortNode): KvNode => ({
	key,
	value: Array.isArray(value) ? value.map(longNode) : value,
});

/** Only `Attributes MiniBoss` counts: it makes a giant. */
const isKept = ({ key, value }: KvNode): boolean =>
	KEPT.has(nameKey(key)) &&
	(nameKey(key) !== "attributes" ||
		(typeof value === "string" && nameKey(value) === "miniboss"));

function cutDown(body: readonly KvNode[]): KvNode[] {
	return body.filter(isKept).map((node) =>
		nameKey(node.key) === "eventchangeattributes" && Array.isArray(node.value)
			? {
					...node,
					value: node.value.map((event) => ({
						...event,
						value: Array.isArray(event.value)
							? cutDown(event.value)
							: event.value,
					})),
				}
			: node
	);
}

/** The templates of one file, ready to be written. */
export const templateRows = (templates: readonly KvNode[]): ShortNode[] =>
	templates.flatMap(({ key, value }) =>
		Array.isArray(value) ? [shortNode({ key, value: cutDown(value) })] : []
	);

export const templatesOfRows = (
	rows: TemplateRows
): Map<string, readonly KvNode[]> =>
	new Map(
		Object.entries(rows).map(([file, nodes]) => [file, nodes.map(longNode)])
	);

/** The same as popfiles, for the missions that name one with `#base`. */
export const templateFiles = (
	templates: ReadonlyMap<string, readonly KvNode[]>
): Map<string, string> =>
	new Map(
		[...templates].map(([file, nodes]) => [
			file,
			writeKv([block("WaveSchedule", [block("Templates", [...nodes])])]),
		])
	);
