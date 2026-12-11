// What the commands manager shows for a search and a category: pure helpers
// (no React), shared by the list, the chips and the dialogs.
import type { CommandItem } from "../types";

/** Query key of the staff command list. */
export const COMMANDS_KEY = ["servers", "admin", "commands"] as const;

export interface CommandGroup {
	category: string;
	items: CommandItem[];
}

/** Commands whose name, alias or description contains the search text (any case). */
export function searchCommands(
	items: readonly CommandItem[],
	search: string
): CommandItem[] {
	const needle = search.trim().toLowerCase();
	if (!needle) {
		return [...items];
	}
	return items.filter(
		(item) =>
			item.command.toLowerCase().includes(needle) ||
			item.alias.toLowerCase().includes(needle) ||
			item.description.toLowerCase().includes(needle)
	);
}

/** Every category of the list, A to Z. */
export function commandCategories(items: readonly CommandItem[]): string[] {
	return [...new Set(items.map((item) => item.category))].sort((a, b) =>
		a.localeCompare(b)
	);
}

/** Order of the commands inside each category. */
export type CommandSort = "name" | "recent";

export const COMMAND_SORT_OPTIONS: { label: string; value: CommandSort }[] = [
	{ label: "Command A to Z", value: "name" },
	{ label: "Recently added", value: "recent" },
];

/** `sort` of the address bar; anything unknown is A to Z. */
export const commandSortOf = (value: string): CommandSort =>
	value === "recent" ? "recent" : "name";

const byName = (a: CommandItem, b: CommandItem) =>
	a.command.localeCompare(b.command);

/**
 * Newest first. The list carries no dates; a command's id is a MongoDB
 * ObjectId, which starts with the time it was created, so ids sort by age.
 */
const byNewest = (a: CommandItem, b: CommandItem) => {
	if (a.id === b.id) {
		return 0;
	}
	return a.id < b.id ? 1 : -1;
};

/**
 * Commands sorted into their categories. Categories are always A to Z; the
 * commands inside follow `sort`.
 */
export function groupCommands(
	items: readonly CommandItem[],
	sort: CommandSort = "name"
): CommandGroup[] {
	const byCategory = new Map<string, CommandItem[]>();
	for (const item of items) {
		const list = byCategory.get(item.category);
		if (list) {
			list.push(item);
		} else {
			byCategory.set(item.category, [item]);
		}
	}
	return [...byCategory.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([category, list]) => ({
			category,
			items: list.sort(sort === "recent" ? byNewest : byName),
		}));
}

/** The command of the list with this name, whatever its case (the API refuses a second one). */
export function findCommand(
	items: readonly CommandItem[],
	name: string,
	exceptId?: string
): CommandItem | undefined {
	const key = name.trim().toLowerCase();
	return items.find(
		(item) => item.id !== exceptId && item.command.toLowerCase() === key
	);
}
