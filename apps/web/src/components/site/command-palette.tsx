"use client";

import { hasRole } from "@hype/auth/role-rank";
import { opensNewTab } from "@hype/contracts/own-site";
import {
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@hype/ui/components/command";
import { ExternalLinkIcon, SearchIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { SearchStatus } from "@/components/core/search-status";
import { SEARCH_MAX } from "@/components/core/site-search";
import { useSiteSearch } from "@/components/core/use-site-search";
import { visibleAdminNavGroups } from "@/config/admin-nav";
import { isNavVisible, type NavEntry, navGroups } from "@/config/nav";
import { navKeywords } from "@/config/nav-keywords";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { openNavHref } from "@/lib/open-nav-href";
import { searchHint } from "@/lib/search-hint";
import { revealSetting } from "@/lib/settings-reveal";
import type { FoundItem } from "@/lib/site-results";
import { viewerOf } from "@/lib/staff-role";

import { CommandRecentPlayers } from "./command-recent-players";
import { CommandResults, resultValue } from "./command-results";
import { SearchAgainItem, SearchNote } from "./command-search-note";
import { SearchDialog } from "./search-dialog";

// Staff only: the console's results never load for a player.
const ConsoleResults = dynamic(
	() =>
		import("@/components/admin/search/admin-search-results").then(
			(m) => m.ConsoleResults
		),
	{ ssr: false }
);

/** The keys that move through the list. */
const MOVES = new Set(["ArrowDown", "ArrowUp", "End", "Home"]);

/**
 * ⌘K palette body (cmdk). With words typed: what the site search finds (the
 * same as /search, #819), the best match on top and highlighted; for staff
 * also what the console search finds (#1126). Empty: the pages the viewer can
 * open and, signed in, their recent players (#1056). Loaded on first open by
 * `CommandMenu`, so cmdk is not part of every route's first-load JS.
 */
export function CommandPalette({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const [query, setQuery] = useState("");
	const [selected, setSelected] = useState("");
	// The viewer moved to a row themself: later answers leave it there.
	const [moved, setMoved] = useState(false);
	// What the console search lists; null until it has answered.
	const [consoleFound, setConsoleFound] = useState<number | null>(null);
	const list = useRef<HTMLDivElement>(null);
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
	const openFound = ({ external, href, reveal }: FoundItem) => {
		if (external) {
			close();
			openNavHref(href);
			return;
		}
		// Like a result of the settings search: its tab, then the row lit up.
		if (reveal) {
			revealSetting(reveal);
		}
		go(href as Route);
	};
	const trimmed = query.trim();
	const { failed, groups, missed, nothing, retry, retrying, searching } =
		useSiteSearch(query);
	const [bestGroup] = groups;
	const [best] = bestGroup?.items ?? [];
	const all = `search ${trimmed}`;
	const first = bestGroup && best ? resultValue(bestGroup, best) : all;
	/** From here on the viewer moves, starting at the lit row. */
	const hold = () => {
		if (!moved) {
			setMoved(true);
			setSelected(first);
		}
	};
	const staffRole = hasRole(viewer?.role, "mod") ? viewer?.role : null;
	// Typed words go to the searches; before that, every page is listed.
	const adminGroups = trimmed
		? []
		: visibleAdminNavGroups(viewer?.role, flags, me?.staffAccess);
	const pages = trimmed ? [] : navGroups;

	return (
		<SearchDialog
			description="Search everything on the site, or jump to a page."
			filter={false}
			onOpenChange={(next) => (next ? onOpenChange(true) : close())}
			onSelectedChange={setSelected}
			open={open}
			selected={trimmed && !moved ? first : selected}
			title="Search"
		>
			<CommandInput
				aria-label="Search"
				maxLength={SEARCH_MAX}
				onKeyDown={(event) => {
					if (MOVES.has(event.key)) {
						hold();
					}
				}}
				onValueChange={(next) => {
					setQuery(next);
					setMoved(false);
					// New words start at their best match, not where the last list was.
					list.current?.scrollTo({ top: 0 });
				}}
				placeholder="Search the whole site…"
				value={query}
			/>
			<SearchStatus
				failed={failed}
				groups={groups}
				missed={missed}
				more={staffRole ? consoleFound : 0}
				searching={searching}
				typed={trimmed !== ""}
			/>
			{/* Before the row under the pointer lights up by itself. */}
			<CommandList onPointerMoveCapture={hold} ref={list}>
				{nothing && !staffRole ? (
					<CommandEmpty className="space-y-1 px-4 py-6 text-center text-sm">
						<p>Nothing matches.</p>
						<p className="text-muted-foreground">{searchHint(trimmed)}</p>
					</CommandEmpty>
				) : null}
				<CommandResults groups={groups} onPick={openFound} />
				{staffRole && trimmed ? (
					<ConsoleResults
						access={me?.staffAccess}
						empty={nothing}
						onDone={close}
						onFound={setConsoleFound}
						query={trimmed}
						role={staffRole}
					/>
				) : null}
				<SearchNote failed={failed} missed={missed} searching={searching} />
				{trimmed ? (
					<CommandGroup forceMount>
						<CommandItem
							forceMount
							onSelect={() =>
								go(`/search?q=${encodeURIComponent(trimmed)}` as Route)
							}
							value={all}
						>
							<SearchIcon />
							See all results for “{trimmed}”
						</CommandItem>
						{failed || missed.length > 0 ? (
							<SearchAgainItem
								disabled={retrying}
								onSelect={retry}
								value={`again ${trimmed}`}
							/>
						) : null}
					</CommandGroup>
				) : null}
				{viewer && !trimmed ? <CommandRecentPlayers onPick={go} /> : null}
				{pages.map((group) => {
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
									keywords={navKeywords(item.href)}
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
											keywords={navKeywords(child.href)}
											onSelect={() => go(child.href)}
											value={`${item.title} ${child.title}`}
										>
											<child.icon />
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
		</SearchDialog>
	);
}
