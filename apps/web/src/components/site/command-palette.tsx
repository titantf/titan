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
import { ExternalLinkIcon, SearchIcon, Settings2Icon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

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
import {
	entryGroup,
	entryHref,
	menuSettings,
	type SettingsEntry,
} from "@/lib/settings-index";
import { revealSetting } from "@/lib/settings-reveal";
import { viewerOf } from "@/lib/staff-role";

import { CommandRecentPlayers } from "./command-recent-players";
import { CommandResults } from "./command-results";

/**
 * ⌘K palette body (cmdk): the site search's results (the same as /search),
 * the settings that match (signed in; the settings search's own index) and
 * the pages the viewer can open; empty and signed in, their recent players
 * (#1056). Loaded on first open by `CommandMenu`, so cmdk is not part of
 * every route's first-load JS.
 */
export function CommandPalette({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const [query, setQuery] = useState("");
	const list = useRef<HTMLDivElement>(null);
	// The first open is also the first render (the palette is fetched on that
	// click or shortcut), and a dialog that starts open does not animate. So
	// it starts closed and opens one render later, like every later time.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const router = useRouter();
	const { data: me } = useMe();
	const viewer = viewerOf(me);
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
	// Like a result of the settings search: its tab, then the row lit up.
	const openSetting = (entry: SettingsEntry) => {
		revealSetting({ anchor: entry.anchor, card: entry.card });
		go(entryHref(entry) as Route);
	};
	const trimmed = query.trim();
	const settings = useMemo(
		() => (me && trimmed ? menuSettings(trimmed) : []),
		[me, trimmed]
	);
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
				onValueChange={(next) => {
					setQuery(next);
					// New words start at their best match, not where the last list was.
					list.current?.scrollTo({ top: 0 });
				}}
				placeholder="Search players, servers, items, pages…"
				value={query}
			/>
			<CommandList ref={list}>
				{search.total > 0 || settings.length > 0 || searching ? null : (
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
				{settings.length > 0 ? (
					<CommandGroup forceMount heading="Settings">
						{settings.map(({ entry }) => (
							<CommandItem
								forceMount
								key={`${entryHref(entry)}-${entry.label}`}
								onSelect={() => openSetting(entry)}
								value={`setting ${entryHref(entry)} ${entry.label}`}
							>
								<Settings2Icon />
								<span className="min-w-0 flex-1 truncate">{entry.label}</span>
								<span className="max-w-[45%] shrink-0 truncate text-muted-foreground text-xs">
									{entryGroup(entry)}
								</span>
							</CommandItem>
						))}
					</CommandGroup>
				) : null}
				{trimmed ? (
					<CommandResults
						onPick={go}
						searching={searching}
						sections={search.sections}
					/>
				) : null}
				{viewer && !trimmed ? <CommandRecentPlayers onPick={go} /> : null}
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
