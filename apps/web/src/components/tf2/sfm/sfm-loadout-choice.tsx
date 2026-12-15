"use client";

// One loadout the cast can wear, as a row of the wardrobe's lists: the class
// on a plate, the loadout's name, and a line under it (how many items, or
// whose it is). Recent and Saved draw their rows with it.

import type { TfClass } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";

import { Choice } from "../choice";
import { classTitle } from "../classes";
import type { LoadoutLink } from "../loadout-link";

/** A loadout in a few words: its own name, else its class. */
export function loadoutTitle(link: LoadoutLink | null, cls: TfClass): string {
	if (link?.name) {
		return link.name;
	}
	return link?.kit
		? `${classTitle(link.cls)} loadout`
		: `Stock ${classTitle(cls)}`;
}

/** How many items a loadout puts on the merc. */
export function itemCount(link: LoadoutLink): string {
	if (!link.kit) {
		return "Stock items";
	}
	const count = Object.keys(link.kit).length;
	return count === 1 ? "1 item" : `${count} items`;
}

export function LoadoutChoice({
	detail,
	link,
	on,
	onWear,
	roomRight = false,
}: {
	/** The line under the name; how many items when left out. */
	detail?: string;
	link: LoadoutLink;
	on: boolean;
	onWear: (link: LoadoutLink) => void;
	/** Leaves room on the right for a button laid over the row. */
	roomRight?: boolean;
}) {
	return (
		<Choice
			className={cn(
				"flex w-full items-center gap-2.5 py-2 pl-2 text-left",
				roomRight ? "pr-9" : "pr-2"
			)}
			on={on}
			onClick={() => onWear(link)}
		>
			<span className="grid h-9 w-[4.75rem] shrink-0 place-items-center rounded-md bg-current/10 font-display font-extrabold text-xs uppercase leading-none">
				{classTitle(link.cls)}
			</span>
			<span className="min-w-0">
				<span className="block truncate font-medium text-sm">
					{loadoutTitle(link, link.cls)}
				</span>
				<span className="block truncate text-xs opacity-75">
					{detail ?? itemCount(link)}
				</span>
			</span>
		</Choice>
	);
}
