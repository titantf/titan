"use client";

import {
	ADMIN_SEARCH_MIN,
	type AdminSearchGroup,
	type AdminSearchHit,
	type AdminSearchKind,
	type AdminSearchResult,
	recordNumberOf,
} from "@hype/contracts/admin-search";
import type { SavedStaffAccess } from "@hype/contracts/staff-access";
import {
	CommandEmpty,
	CommandGroup,
	CommandItem,
} from "@hype/ui/components/command";
import { useQuery } from "@tanstack/react-query";
import {
	BugIcon,
	ClipboardListIcon,
	FileTextIcon,
	FlagIcon,
	GavelIcon,
	GemIcon,
	HandshakeIcon,
	LifeBuoyIcon,
	type LucideIcon,
	MapIcon,
	PackageIcon,
	ReceiptIcon,
	ScaleIcon,
	ServerIcon,
	ShoppingCartIcon,
	UserIcon,
} from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo } from "react";

import {
	PlayerLevel,
	PlayerPicture,
	ReadFlairName,
} from "@/components/admin/kit/player-parts";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useFlags } from "@/hooks/use-flags";
import { api } from "@/lib/api-client";
import { anchorOf, reveal } from "@/lib/reveal-anchor";

import { type ConsoleEntry, consoleEntries } from "./admin-search-index";
import { matchEntries } from "./admin-search-match";

const KIND_ICONS: Record<AdminSearchKind, LucideIcon> = {
	appeals: GavelIcon,
	applications: ClipboardListIcon,
	invoices: FileTextIcon,
	issues: BugIcon,
	items: PackageIcon,
	mapRequests: MapIcon,
	orders: ReceiptIcon,
	players: UserIcon,
	reports: FlagIcon,
	reviews: ScaleIcon,
	serverOrders: ShoppingCartIcon,
	servers: ServerIcon,
	sponsorships: HandshakeIcon,
	tickets: LifeBuoyIcon,
	titanium: GemIcon,
};

/** The rows' names in the list, for whoever lights one up. */
export const entryValue = (entry: ConsoleEntry) => `console ${entry.href}`;
export const hitValue = (kind: AdminSearchKind, hit: AdminSearchHit) =>
	`console ${kind} ${hit.id}`;

/** Console pages and settings listed in the site's search. */
const SITE_LIMIT = 5;

const askServer = (q: string) =>
	q.length >= ADMIN_SEARCH_MIN || recordNumberOf(q) !== null;

/** What the server finds in the console for the typed words. */
export function useAdminSearch(trimmed: string) {
	const words = useDebouncedValue(trimmed, 250);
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
	return {
		error: asking && !searching && server.isError ? server.error : null,
		groups: asking && !searching ? (server.data?.groups ?? []) : [],
		searching,
	};
}

/** Opens a result; a setting's row is lit up once its page has drawn it. */
export function useOpenConsole() {
	const router = useRouter();
	return (href: string) => {
		router.push(href as Route);
		const anchor = anchorOf(href);
		if (anchor) {
			reveal({ anchor });
		}
	};
}

function HitIcon({
	hit,
	kind,
}: {
	hit: AdminSearchHit;
	kind: AdminSearchKind;
}) {
	const Icon = KIND_ICONS[kind];
	if (hit.steamId) {
		return (
			<PlayerPicture
				className="size-6 shrink-0"
				player={{ avatar: hit.image, name: hit.title, steamId: hit.steamId }}
			/>
		);
	}
	if (!hit.image) {
		return <Icon />;
	}
	return (
		// biome-ignore lint/performance/noImgElement: a small item picture; next/image adds nothing here.
		<img
			alt=""
			className="size-6 shrink-0 rounded-md object-cover"
			height={24}
			src={hit.image}
			width={24}
		/>
	);
}

/** A player's name with their flair and level; any other title as it is. */
function HitTitle({
	hit,
	kind,
}: {
	hit: AdminSearchHit;
	kind: AdminSearchKind;
}) {
	if (kind !== "players") {
		return hit.title;
	}
	return (
		<span className="flex min-w-0 items-center gap-1.5">
			<ReadFlairName className="min-w-0 truncate" steamId={hit.steamId}>
				{hit.title}
			</ReadFlairName>
			<PlayerLevel brief steamId={hit.steamId} />
		</span>
	);
}

/** The name and where it is: under each other on a phone, else side by side. */
function Line({ sub, title }: { sub?: string; title: ReactNode }) {
	return (
		<span className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:gap-3">
			<span className="min-w-0 truncate md:flex-1">{title}</span>
			{sub ? (
				<span className="truncate text-muted-foreground text-xs md:max-w-[45%]">
					{sub}
				</span>
			) : null}
		</span>
	);
}

/** The server's results, a group per kind. */
export function AdminHitGroups({
	groups,
	onPick,
	prefix = "",
}: {
	groups: AdminSearchGroup[];
	onPick: (href: string) => void;
	/** Before each heading, where the console's groups stand among others. */
	prefix?: string;
}) {
	return groups.map((group) => (
		<CommandGroup
			forceMount
			heading={`${prefix}${group.title}`}
			key={group.kind}
		>
			{group.items.map((hit) => (
				<CommandItem
					forceMount
					key={hit.id}
					onSelect={() => onPick(hit.href)}
					value={hitValue(group.kind, hit)}
				>
					<HitIcon hit={hit} kind={group.kind} />
					<Line
						sub={hit.sub}
						title={<HitTitle hit={hit} kind={group.kind} />}
					/>
				</CommandItem>
			))}
		</CommandGroup>
	));
}

/** Staff pages and settings. */
export function ConsoleEntryGroup({
	entries,
	heading,
	onPick,
}: {
	entries: ConsoleEntry[];
	heading: string;
	onPick: (href: string) => void;
}) {
	if (entries.length === 0) {
		return null;
	}
	return (
		<CommandGroup forceMount heading={heading}>
			{entries.map((entry) => (
				<CommandItem
					forceMount
					key={entry.href}
					onSelect={() => onPick(entry.href)}
					value={entryValue(entry)}
				>
					<entry.icon />
					<Line sub={entry.sub} title={entry.title} />
				</CommandItem>
			))}
		</CommandGroup>
	);
}

/**
 * The console's results inside the site's own search, for staff (#1126):
 * what the console search finds for the same words, cut to the viewer's role.
 */
export function ConsoleResults({
	access,
	empty,
	onDone,
	onFound,
	query,
	role,
}: {
	/** `me.staffAccess`: what the owner changed (#498). */
	access?: SavedStaffAccess;
	/** The site itself found nothing: say so when the console did not either. */
	empty: boolean;
	onDone: () => void;
	/** How many rows are listed here; null while the server searches. */
	onFound: (count: number | null) => void;
	query: string;
	role: string;
}) {
	const flags = useFlags();
	const open = useOpenConsole();
	const { groups, searching } = useAdminSearch(query);
	const entries = useMemo(
		() => consoleEntries(role, flags, access),
		[role, flags, access]
	);
	const local = matchEntries(entries, query, SITE_LIMIT);
	const found = searching
		? null
		: groups.reduce((sum, group) => sum + group.items.length, local.length);
	useEffect(() => onFound(found), [found, onFound]);
	const pick = (href: string) => {
		onDone();
		open(href);
	};
	if (empty && found === 0) {
		return <CommandEmpty>Nothing matches.</CommandEmpty>;
	}
	return (
		<>
			<ConsoleEntryGroup
				entries={local}
				heading="Console · Pages and settings"
				onPick={pick}
			/>
			<AdminHitGroups groups={groups} onPick={pick} prefix="Console · " />
		</>
	);
}
