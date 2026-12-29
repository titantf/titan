// Robot templates that start from each other (titantf/titan#4958). TF2 follows
// a template to the one it starts from while it loads the mission, so one that
// comes back to itself never ends and the server crashes.
import { childText, type KvNode } from "./keyvalues";

/** How much of a name a message repeats. */
const SHOWN = 60;

const id = (name: string) => name.trim().toLowerCase();
const shown = (name: string) => name.trim().slice(0, SHOWN);

/** What is wrong with each template that comes back to itself. */
export function templateLoops(templates: readonly KvNode[]): string[] {
	const startsFrom = new Map<string, string>();
	for (const { key, value } of templates) {
		// The game takes the first template of a name.
		if (!startsFrom.has(id(key))) {
			const from =
				typeof value === "string" ? "" : childText(value, "Template");
			startsFrom.set(id(key), from);
		}
	}
	const comesBack = (name: string): boolean => {
		const seen = new Set<string>();
		let at = id(startsFrom.get(name) ?? "");
		while (at && at !== name && !seen.has(at)) {
			seen.add(at);
			at = id(startsFrom.get(at) ?? "");
		}
		return at === name;
	};
	const looped = new Map(
		templates
			.filter(({ key }) => id(key) && comesBack(id(key)))
			.map(({ key }) => [id(key), key])
	);
	return [...looped].map(([name, key]) => {
		const from = startsFrom.get(name) ?? "";
		return id(from) === name
			? `template ${shown(key)} starts from itself, so the server would crash`
			: `template ${shown(key)} starts from ${shown(from)}, which starts from it again, so the server would crash`;
	});
}
