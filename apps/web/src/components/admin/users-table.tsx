"use client";

import type { AdminUserPage } from "@hype/contracts/admin";
import {
	ADMIN_USER_SORTS,
	type AdminUserSort,
} from "@hype/contracts/staff-people";
import { buttonVariants } from "@hype/ui/components/button";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { UsersIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { steamAccountPath } from "@/config/player-pages";
import { api } from "@/lib/api-client";

import { useSearchText } from "./content/use-search-text";
import {
	FilterBar,
	FilterChips,
	type FilterOption,
	SearchField,
	SortSelect,
} from "./kit/controls";
import { LoadError } from "./kit/load-error";
import { EmptyState, Panel } from "./kit/surface";
import { useUrlFilters } from "./kit/use-url-filters";
import { RowsSkeleton } from "./people/list-states";
import { PlayersTable } from "./people/players-table";
import { readPlayerQuery } from "./pickers/player-query";
import { SimpleSelect } from "./simple-select";

export const userHref = (id: string) => `/admin/users/${id}` as Route;

/** Shortest free-text query sent to the API (SteamIDs/ids are longer). */
export const MIN_QUERY_LENGTH = 2;

const PAGE_SIZE = 25;

/**
 * Filters in the address bar. `role=user` and `banned=0` have no control of
 * their own any more, but links shared before still filter by them.
 */
const DEFAULTS = {
	banned: "",
	plus: "",
	q: "",
	role: "",
	sort: "seen",
	staff: "",
};

type Chip = "all" | "banned" | "staff" | "plus";

const STAFF_ROLES = ["mod", "admin", "root"];
const ROLES = ["user", ...STAFF_ROLES];

const SORT_OPTIONS: { label: string; value: AdminUserSort }[] = [
	{ label: "Last seen", value: "seen" },
	{ label: "Newest first", value: "joined" },
	{ label: "Oldest first", value: "oldest" },
	{ label: "Name A to Z", value: "name" },
];

/** The role select shown with the Staff chip. */
type StaffRoleFilter = "any" | "mod" | "admin" | "root";
const STAFF_ROLE_OPTIONS: { label: string; value: StaffRoleFilter }[] = [
	{ label: "All staff", value: "any" },
	{ label: "Moderators", value: "mod" },
	{ label: "Admins", value: "admin" },
	{ label: "Owners", value: "root" },
];

const EMPTY: Record<Chip, { hint: string; title: string }> = {
	all: {
		hint: "Try the start of a name, a username, or a SteamID in any format.",
		title: "No players found",
	},
	banned: {
		hint: "Nobody matching this search is banned right now.",
		title: "No banned players",
	},
	plus: {
		hint: "Nobody matching this search has Titan+ right now. Staff who only have it with their role are not counted.",
		title: "No Titan+ players",
	},
	staff: {
		hint: "Nobody matching this search has that staff role.",
		title: "No staff found",
	},
};

function chipOf(f: typeof DEFAULTS): Chip {
	if (f.banned === "1") {
		return "banned";
	}
	if (f.plus === "1") {
		return "plus";
	}
	return f.staff === "1" || STAFF_ROLES.includes(f.role) ? "staff" : "all";
}

const sortOf = (value: string): AdminUserSort =>
	ADMIN_USER_SORTS.find((s) => s === value) ?? "seen";

/** What an old link still narrows by, with a way out. */
function LegacyFilterNote({
	noStaff,
	notBanned,
	onClear,
}: {
	noStaff: boolean;
	notBanned: boolean;
	onClear: () => void;
}) {
	if (!(noStaff || notBanned)) {
		return null;
	}
	return (
		<p className="text-muted-foreground text-sm">
			This link also narrows the list
			{noStaff ? " to players without a staff role" : ""}
			{noStaff && notBanned ? " and" : ""}
			{notBanned ? " to players who are not banned" : ""}.{" "}
			<button
				className="font-medium text-foreground underline underline-offset-4"
				onClick={onClear}
				type="button"
			>
				Show everyone
			</button>
		</p>
	);
}

/** Nobody found: a SteamID still opens what is kept by Steam account (#6454). */
function NoPlayers({ chip, q }: { chip: Chip; q: string }) {
	const steamId = chip === "all" ? readPlayerQuery(q)?.steamId : null;
	return (
		<EmptyState
			action={
				steamId ? (
					<Link
						className={buttonVariants({ variant: "secondary" })}
						href={steamAccountPath(steamId) as Route}
					>
						Open this Steam account
					</Link>
				) : null
			}
			hint={
				steamId
					? "No titan.tf account has this SteamID. The anti-cheat detections are kept by Steam account."
					: EMPTY[chip].hint
			}
			icon={UsersIcon}
			title={EMPTY[chip].title}
		/>
	);
}

/** Players: search, filter, sort; a row opens the player page. */
export function UsersTable() {
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const [text, setText] = useSearchText(
		filters.q,
		(q) => setFilters({ q }),
		MIN_QUERY_LENGTH
	);

	const chip = chipOf(filters);
	const sort = sortOf(filters.sort);
	const role = ROLES.includes(filters.role) ? filters.role : undefined;
	const banned =
		filters.banned === "1" || filters.banned === "0"
			? filters.banned
			: undefined;
	const plus = filters.plus === "1" ? 1 : undefined;
	const staff = filters.staff === "1" ? 1 : undefined;

	const query = useInfiniteQuery({
		getNextPageParam: (last: AdminUserPage) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<AdminUserPage>("/api/admin/users", {
				banned,
				counts: 1,
				limit: PAGE_SIZE,
				page: pageParam,
				plus,
				q: filters.q || undefined,
				role,
				sort,
				staff,
			}),
		queryKey: [
			"admin",
			"users",
			{ banned, plus, q: filters.q, role, sort, staff },
		],
	});
	const { data, isPending, error, refetch, isFetching } = query;
	const items = uniqueItems(data?.pages, (u) => u.id);
	const counts = data?.pages[0]?.counts;
	const chips: FilterOption<Chip>[] = [
		{ count: counts?.all, label: "All", value: "all" },
		{ count: counts?.banned, label: "Banned", value: "banned" },
		{ count: counts?.staff, label: "Staff", value: "staff" },
		{ count: counts?.plus, label: "Titan+", value: "plus" },
	];

	return (
		<>
			<FilterBar>
				<SearchField
					label="Search players"
					onChange={setText}
					placeholder="Name, SteamID or user id"
					value={text}
				/>
				<FilterChips
					label="Show"
					onChange={(next) =>
						setFilters({
							banned: next === "banned" ? "1" : "",
							plus: next === "plus" ? "1" : "",
							role: "",
							staff: next === "staff" ? "1" : "",
						})
					}
					options={chips}
					value={chip}
				/>
				{chip === "staff" ? (
					<SimpleSelect
						aria-label="Staff role"
						onChange={(next) =>
							setFilters({ role: next === "any" ? "" : next, staff: "1" })
						}
						options={STAFF_ROLE_OPTIONS}
						value={
							STAFF_ROLE_OPTIONS.find((o) => o.value === role)?.value ?? "any"
						}
					/>
				) : null}
				<SortSelect
					onChange={(next) => setFilters({ sort: next })}
					options={SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			<LegacyFilterNote
				noStaff={role === "user"}
				notBanned={banned === "0"}
				onClear={() => setFilters({ banned: "", role: "" })}
			/>
			{isPending ? <RowsSkeleton rows={10} /> : null}
			{error && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the players"
				/>
			) : null}
			{data && items.length === 0 ? (
				<NoPlayers chip={chip} q={filters.q} />
			) : null}
			{data && items.length > 0 ? (
				<Panel
					className="transition-opacity data-[stale=true]:opacity-60"
					data-stale={isFetching}
					flush
				>
					<PlayersTable items={items} />
				</Panel>
			) : null}
			{data && items.length > 0 ? (
				<InfiniteEnd count={items.length} noun="players" query={query} />
			) : null}
		</>
	);
}
