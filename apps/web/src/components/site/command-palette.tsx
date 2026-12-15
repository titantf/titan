"use client";

import { opensNewTab } from "@hype/contracts/own-site";
import {
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@hype/ui/components/command";
import { ExternalLinkIcon, SearchIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { SEARCH_MAX } from "@/components/core/site-search";
import {
	useDebouncedQuery,
	useSiteSearch,
} from "@/components/core/use-site-search";
import { visibleAdminNavGroups } from "@/config/admin-nav";
import { isNavVisible, type NavEntry, navGroups } from "@/config/nav";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { openNavHref } from "@/lib/open-nav-href";

import { CommandResults } from "./command-results";

/**
 * ⌘K palette body (cmdk): the site search's results (the same as /search) and
 * the pages the viewer can open. Loaded on first open by `CommandMenu`, so
 * cmdk is not part of every route's first-load JS.
 */
export function CommandPalette({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const [query, setQuery] = useState("");
	// The first open is also the first render (the palette is fetched on that
	// click or shortcut), and a dialog that starts open does not animate. So
	// it starts closed and opens one render later, like every later time.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const router = useRouter();
	const { data: me } = useMe();
	const viewer = me?.user ?? null;
	const flags = useFlags();

	const close = () => {
		onOpenChange(false);
		setQuery("");
	};
	const go = (href: Route) => {
		close();
		router.push(href);
	};
	const openEntry = (item: NavEntry) => {
		if (item.external) {
			close();
			openNavHref(item.href);
			return;
		}
		go(item.href);
	};
	const trimmed = query.trim();
	const words = useDebouncedQuery(query);
	const search = useSiteSearch(words);
	// Words typed but not searched yet count as searching, so the results of
	// the last words never stand under new ones.
	const searching = search.ready && (search.isPending || words !== trimmed);
	const adminGroups = visibleAdminNavGroups(viewer?.role, flags);

	return (
		<CommandDialog
			description="Search players, servers, items and posts, or jump to a page."
			onOpenChange={(next) => (next ? onOpenChange(true) : close())}
			open={open && mounted}
			title="Search"
		>
			<CommandInput
				aria-label="Search"
				maxLength={SEARCH_MAX}
				onValueChange={setQuery}
				placeholder="Search players, servers, items, pages…"
				value={query}
			/>
			<CommandList>
				{search.total > 0 || searching ? null : (
					<CommandEmpty>Nothing matches.</CommandEmpty>
				)}
				{trimmed ? (
					<CommandGroup forceMount heading="Search">
						<CommandItem
							forceMount
							onSelect={() =>
								go(`/search?q=${encodeURIComponent(trimmed)}` as Route)
							}
							value={`search ${trimmed}`}
						>
							<SearchIcon />
							See all results for “{trimmed}”
						</CommandItem>
					</CommandGroup>
				) : null}
				{trimmed ? (
					<CommandResults
						onPick={go}
						searching={searching}
						sections={search.sections}
					/>
				) : null}
				{navGroups.map((group) => {
					const items = group.items.filter((item) =>
						isNavVisible(item, viewer, flags)
					);
					if (items.length === 0) {
						return null;
					}
					return (
						<CommandGroup heading={group.title} key={group.title}>
							{items.flatMap((item) => [
								<CommandItem
									key={item.href}
									keywords={item.keywords}
									onSelect={() => openEntry(item)}
									value={`${group.title} ${item.title}`}
								>
									<item.icon />
									{item.title}
									{item.external && opensNewTab(item.href) ? (
										<ExternalLinkIcon className="ml-auto opacity-60" />
									) : null}
								</CommandItem>,
								...(item.children ?? [])
									.filter((child) => isNavVisible(child, viewer, flags))
									.map((child) => (
										<CommandItem
											key={child.href}
											keywords={child.keywords}
											onSelect={() => go(child.href)}
											value={`${item.title} ${child.title}`}
										>
											<item.icon />
											{child.title}
										</CommandItem>
									)),
							])}
						</CommandGroup>
					);
				})}
				{adminGroups.map((group) => (
					<CommandGroup heading={`Admin · ${group.title}`} key={group.title}>
						{group.items.map((item) => (
							<CommandItem
								key={item.href}
								keywords={["admin", item.description ?? ""]}
								onSelect={() => go(item.href)}
								value={`admin ${group.title} ${item.title}`}
							>
								<item.icon />
								{item.title}
							</CommandItem>
						))}
					</CommandGroup>
				))}
			</CommandList>
		</CommandDialog>
	);
}
