"use client";

import { CommandGroup, CommandItem } from "@hype/ui/components/command";
import type { Route } from "next";

import { SearchResultBody } from "@/components/core/search-result";
import type { SearchSection } from "@/components/core/types";

/**
 * The site search's results inside the palette, the same as /search shows for
 * the same words: a group per kind (players, servers, items, posts, threads).
 * cmdk does not filter them again (`forceMount`): the server already matched
 * them, often on words their titles do not show.
 */
export function CommandResults({
	sections,
	searching,
	onPick,
}: {
	sections: SearchSection[];
	searching: boolean;
	onPick: (href: Route) => void;
}) {
	if (searching) {
		return (
			<CommandGroup forceMount heading="Results">
				<p className="text-muted-foreground px-2 py-1.5 text-sm">Searching…</p>
			</CommandGroup>
		);
	}
	return sections.map((section) => (
		<CommandGroup forceMount heading={section.title} key={section.key}>
			{section.items.map((item) => (
				<CommandItem
					forceMount
					key={`${section.key}-${item.id}`}
					onSelect={() => onPick(item.href as Route)}
					value={`result ${section.key} ${item.id}`}
				>
					<SearchResultBody avatarClassName="size-6" item={item} />
				</CommandItem>
			))}
		</CommandGroup>
	));
}
