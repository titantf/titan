"use client";

import {
	ADMIN_SEARCH_MAX,
	ADMIN_SEARCH_MIN,
	type AdminSearchHit,
	type AdminSearchKind,
	type AdminSearchResult,
	recordNumberOf,
} from "@hype/contracts/admin-search";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@hype/ui/components/command";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Spinner } from "@hype/ui/components/spinner";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	BugIcon,
	FileTextIcon,
	FlagIcon,
	HistoryIcon,
	LifeBuoyIcon,
	type LucideIcon,
	PackageIcon,
	ReceiptIcon,
	ScaleIcon,
	SearchIcon,
	ServerIcon,
	UserIcon,
	XIcon,
} from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { api, errorMessage } from "@/lib/api-client";
import { anchorOf, reveal } from "@/lib/reveal-anchor";

import { consoleEntries } from "./admin-search-index";
import { matchEntries } from "./admin-search-match";
import { useRecentSearches } from "./recent-searches";

const KIND_ICONS: Record<AdminSearchKind, LucideIcon> = {
	invoices: FileTextIcon,
	issues: BugIcon,
	items: PackageIcon,
	orders: ReceiptIcon,
	players: UserIcon,
	reports: FlagIcon,
	reviews: ScaleIcon,
	servers: ServerIcon,
	tickets: LifeBuoyIcon,
};

/** Pages and settings shown under the server's results. */
const LOCAL_LIMIT = 8;
/** Pages shown before anything is typed. */
const START_PAGES = 6;

const askServer = (q: string) =>
	q.length >= ADMIN_SEARCH_MIN || recordNumberOf(q) !== null;

function HitIcon({
	hit,
	kind,
}: {
	hit: AdminSearchHit;
	kind: AdminSearchKind;
}) {
	const Icon = KIND_ICONS[kind];
	if (!hit.image) {
		return <Icon />;
	}
	return (
		<Avatar className={cn("size-6 shrink-0", kind === "items" && "rounded-md")}>
			<AvatarImage alt="" src={hit.image} />
		</Avatar>
	);
}

/**
 * The staff console search (#1126): players, orders, items, servers,
 * tickets, reports, issues, ban reviews and invoices from `/api/admin/search` (each group
 * only for the roles that may open it), plus the console's pages and
 * settings found right here. Picking a setting opens its page and lights
 * up its row.
 */
function AdminSearchBody({
	onDone,
	phone,
}: {
	onDone: () => void;
	phone: boolean;
}) {
	const router = useRouter();
	const { data: me } = useMe();
	const flags = useFlags();
	const { clear, recent, remember } = useRecentSearches();
	const [query, setQuery] = useState("");
	const trimmed = query.trim();
	const words = useDebouncedValue(trimmed, 250);
	const entries = useMemo(
		() => consoleEntries(me?.user?.role, flags),
		[me?.user?.role, flags]
	);
	const local = trimmed
		? matchEntries(entries, trimmed, LOCAL_LIMIT)
		: entries.filter((e) => !e.href.includes("#")).slice(0, START_PAGES);

	const server = useQuery({
		enabled: askServer(words),
		queryFn: () =>
			api.get<AdminSearchResult>("/api/admin/search", { q: words }),
		queryKey: ["admin", "search", words],
		staleTime: 30_000,
	});
	const asking = askServer(trimmed);
	// Words typed but not searched yet count as searching, so the results of
	// the last words never stand under new ones.
	const searching = asking && (words !== trimmed || server.isFetching);
	const groups = asking && !searching ? (server.data?.groups ?? []) : [];

	const go = (href: string) => {
		if (trimmed) {
			remember(trimmed);
		}
		onDone();
		router.push(href as Route);
		const anchor = anchorOf(href);
		if (anchor) {
			reveal({ anchor });
		}
	};

	const found = groups.length + local.length;
	return (
		<Command
			className="min-h-0 flex-1 bg-transparent"
			label="Search the console"
			shouldFilter={false}
		>
			<CommandInput
				aria-label="Search the console"
				maxLength={ADMIN_SEARCH_MAX}
				onValueChange={setQuery}
				placeholder="Players, orders, items, servers, settings…"
				value={query}
			/>
			<CommandList className={cn(phone && "max-h-none min-h-0 flex-1")}>
				{searching ? (
					<div
						aria-live="polite"
						className="flex items-center gap-2 px-3 py-2 text-muted-foreground text-sm"
						role="status"
					>
						<Spinner className="size-4" />
						Searching…
					</div>
				) : null}
				{server.isError && asking && !searching ? (
					<p className="px-3 py-2 text-destructive text-sm" role="alert">
						{errorMessage(server.error, "The search did not work.")}
					</p>
				) : null}
				{trimmed && found === 0 && !searching ? (
					<CommandEmpty className="px-4">
						Nothing in the console matches. Try a name, SteamID, order or ticket
						number.
					</CommandEmpty>
				) : null}
				{!trimmed && recent.length > 0 ? (
					<CommandGroup heading="Recent searches">
						{recent.map((r) => (
							<CommandItem
								key={r}
								onSelect={() => setQuery(r)}
								value={`r ${r}`}
							>
								<HistoryIcon />
								{r}
							</CommandItem>
						))}
						<CommandItem onSelect={clear} value="clear recent">
							<XIcon />
							<span className="text-muted-foreground">
								Clear recent searches
							</span>
						</CommandItem>
					</CommandGroup>
				) : null}
				{groups.map((group) => (
					<CommandGroup heading={group.title} key={group.kind}>
						{group.items.map((hit) => (
							<CommandItem
								key={hit.id}
								onSelect={() => go(hit.href)}
								value={`${group.kind} ${hit.id}`}
							>
								<HitIcon hit={hit} kind={group.kind} />
								<span className="min-w-0 flex-1 truncate">{hit.title}</span>
								{hit.sub ? (
									<span className="max-w-[45%] truncate text-muted-foreground text-xs">
										{hit.sub}
									</span>
								) : null}
							</CommandItem>
						))}
					</CommandGroup>
				))}
				{local.length > 0 ? (
					<CommandGroup heading={trimmed ? "Pages and settings" : "Pages"}>
						{local.map((entry) => (
							<CommandItem
								key={entry.href}
								onSelect={() => go(entry.href)}
								value={`l ${entry.href}`}
							>
								<entry.icon />
								<span className="min-w-0 flex-1 truncate">{entry.title}</span>
								{entry.sub ? (
									<span className="max-w-[45%] truncate text-muted-foreground text-xs">
										{entry.sub}
									</span>
								) : null}
							</CommandItem>
						))}
					</CommandGroup>
				) : null}
				{trimmed ? (
					<CommandGroup heading="Everywhere">
						<CommandItem
							onSelect={() => go(`/search?q=${encodeURIComponent(trimmed)}`)}
							value="site search"
						>
							<SearchIcon />
							Search all of titan.tf for “{trimmed}”
						</CommandItem>
					</CommandGroup>
				) : null}
			</CommandList>
		</Command>
	);
}

/**
 * Where the console search opens: a dialog on a computer, a bottom sheet of
 * half the screen on a phone (its list scrolls inside, the box stays on top).
 */
export function AdminSearchPalette({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const phone = useIsMobile();
	// The first open is also the first render (the palette is fetched on that
	// click or shortcut), and a dialog that starts open does not animate.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const close = () => onOpenChange(false);
	if (phone) {
		return (
			<BottomSheet
				onOpenChange={onOpenChange}
				open={open && mounted}
				title="Search the console"
			>
				<SheetBody className="flex flex-col overflow-hidden px-1 pb-2">
					{open ? <AdminSearchBody onDone={close} phone /> : null}
				</SheetBody>
			</BottomSheet>
		);
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={open && mounted}>
			<DialogHeader className="sr-only">
				<DialogTitle>Search the console</DialogTitle>
				<DialogDescription>
					Find players, orders, items, servers, tickets, reports, issues and
					settings, or jump to a staff page.
				</DialogDescription>
			</DialogHeader>
			<DialogContent
				className="top-1/4 translate-y-0 overflow-hidden rounded-xl! p-0 sm:max-w-xl"
				showCloseButton={false}
			>
				{open ? <AdminSearchBody onDone={close} phone={false} /> : null}
			</DialogContent>
		</Dialog>
	);
}
