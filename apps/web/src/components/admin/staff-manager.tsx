"use client";

import { highestRole } from "@hype/auth/role-rank";
import type { StaffMeta } from "@hype/contracts/admin";
import type { TeamMember } from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import {
	ActivityIcon,
	ArrowLeftIcon,
	SearchIcon,
	ShieldIcon,
	UserIcon,
	UserPlusIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { TEAM_KEY, useTeam } from "@/components/admin-xp/queries";
import { StaffXpDetail } from "@/components/admin-xp/staff-xp-detail";
import {
	STAFF_PARAM,
	staffIdOf,
	teamLevelsHref,
} from "@/components/admin-xp/team-levels-href";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

import {
	FilterBar,
	FilterChips,
	SearchField,
	SortSelect,
} from "./kit/controls";
import { LoadError } from "./kit/load-error";
import { EmptyState, StaffPage } from "./kit/surface";
import { useUrlFilters } from "./kit/use-url-filters";
import { RowsSkeleton } from "./people/list-states";
import { PlayerPicker } from "./people/player-picker";
import {
	filterTeam,
	sortTeam,
	teamRoleOptions,
	teamSortOf,
	teamSortOptions,
} from "./people/team-filter";
import { TeamTable } from "./people/team-table";
import { StaffRoleDialog } from "./staff-role-dialog";

/** Search, role and order live in the address bar, like on the paged lists. */
const DEFAULTS = { q: "", role: "all", sort: "role" };

interface Editing {
	current: StaffMeta | null;
	id: string;
	name: string;
}

const metaOf = (member: TeamMember): StaffMeta => ({
	expiresAt: member.grant?.expiresAt ?? null,
	flags: member.grant?.flags ?? "",
	nickname: member.grant?.nickname ?? "",
	role: highestRole(member.role),
	servers: member.grant?.servers ?? ["*"],
});

interface TeamProps {
	/** Owners: who is on the team, their role and when it ends. */
	canManage: boolean;
	viewerId: string;
}

/** The one table of the team, with search, role filter and order. */
function TeamList({
	canManage,
	hrefOf,
	viewerId,
}: TeamProps & { hrefOf: (userId: string) => Route }) {
	const queryClient = useQueryClient();
	const [picking, setPicking] = useState(false);
	const [editing, setEditing] = useState<Editing | null>(null);
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	// The team is loaded whole: typing filters at once, the address follows.
	const [text, setText] = useState(filters.q);
	const settled = useDebouncedValue(text.trim(), 300);
	// Only a settled keystroke writes the address; the filters change
	// identity on every navigation and must not re-run this.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (settled !== filters.q) {
			setFilters({ q: settled });
		}
	}, [settled]);

	const { data, isPending, error, refetch } = useTeam();
	const members = useMemo(() => data?.items ?? [], [data]);
	const roles = useMemo(() => teamRoleOptions(members), [members]);
	const role = roles.find((r) => r.value === filters.role)?.value ?? "all";
	const sort = teamSortOf(filters.sort, canManage);
	const shown = useMemo(
		() => sortTeam(filterTeam(members, text, role), sort),
		[members, text, role, sort]
	);

	return (
		<StaffPage
			actions={
				<>
					<Button
						nativeButton={false}
						render={<Link href={hrefOf(viewerId)} />}
						variant="outline"
					>
						<UserIcon />
						Your XP
					</Button>
					{canManage ? (
						<>
							<Button
								nativeButton={false}
								render={<Link href="/admin/staff/activity" />}
								variant="outline"
							>
								<ActivityIcon />
								Activity
							</Button>
							<Button onClick={() => setPicking(true)}>
								<UserPlusIcon />
								Add member
							</Button>
						</>
					) : null}
				</>
			}
			description="Everyone on the team, with their role, and the level they earned with staff work."
			title="Team"
		>
			{members.length > 0 ? (
				<FilterBar>
					<SearchField
						label="Search the team"
						onChange={setText}
						placeholder="Name, SteamID or role"
						value={text}
					/>
					{/* "All staff" and one role would be the same list twice. */}
					{roles.length > 2 ? (
						<FilterChips
							label="Role"
							onChange={(next) => setFilters({ role: next })}
							options={roles}
							value={role}
						/>
					) : null}
					<SortSelect
						onChange={(next) => setFilters({ sort: next })}
						options={teamSortOptions(canManage)}
						value={sort}
					/>
				</FilterBar>
			) : null}
			{isPending ? <RowsSkeleton rows={8} /> : null}
			{error && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the team"
				/>
			) : null}
			{data && members.length === 0 ? (
				<EmptyState
					hint="Nobody has a staff role."
					icon={ShieldIcon}
					title="No team yet"
				/>
			) : null}
			{members.length > 0 && shown.length === 0 ? (
				<EmptyState
					action={
						<Button
							onClick={() => {
								setText("");
								setFilters({ q: "", role: "all" });
							}}
							variant="outline"
						>
							Show all staff
						</Button>
					}
					hint="Try a name, a SteamID, or a role such as moderator."
					icon={SearchIcon}
					title="Nobody on the team matches"
				/>
			) : null}
			{shown.length > 0 ? (
				<TeamTable
					canManage={canManage}
					hrefOf={hrefOf}
					members={shown}
					onEdit={(m) =>
						setEditing({ current: metaOf(m), id: m.id, name: m.name })
					}
					viewerId={viewerId}
				/>
			) : null}
			{canManage ? (
				<PlayerPicker
					onOpenChange={setPicking}
					onPick={(u) => {
						setPicking(false);
						// Someone already on the team: edit their real role, not a blank one.
						const member = members.find((m) => m.id === u.id);
						let current: StaffMeta | null = null;
						if (member) {
							current = metaOf(member);
						} else if (u.role !== "user") {
							current = {
								expiresAt: null,
								flags: "",
								nickname: u.name,
								role: u.role,
								servers: ["*"],
							};
						}
						setEditing({ current, id: u.id, name: u.name });
					}}
					open={picking}
					viewerId={viewerId}
				/>
			) : null}
			{editing ? (
				<StaffRoleDialog
					current={editing.current}
					key={editing.id}
					onDone={() => queryClient.invalidateQueries({ queryKey: TEAM_KEY })}
					onOpenChange={(o) => {
						if (!o) {
							setEditing(null);
						}
					}}
					open
					userId={editing.id}
					userName={editing.name}
				/>
			) : null}
		</StaffPage>
	);
}

/**
 * Team (legacy manage.php, #1333): one table of everyone on the team, or with
 * `?staff=` one staff member's level, XP sources and history. Every change of
 * staff member is a new history entry, so Back and Forward walk through what
 * you looked at, and the table's own filters stay in the address.
 */
export function StaffManager({ canManage, viewerId }: TeamProps) {
	const params = useSearchParams();
	const query = params.toString();
	const staff = staffIdOf(params.get(STAFF_PARAM));
	if (!staff) {
		return (
			<TeamList
				canManage={canManage}
				hrefOf={(id) => teamLevelsHref(id, 1, query)}
				viewerId={viewerId}
			/>
		);
	}
	return (
		<StaffPage
			actions={
				<Button
					nativeButton={false}
					render={<Link href={teamLevelsHref(undefined, 1, query)} />}
					variant="outline"
				>
					<ArrowLeftIcon />
					All staff
				</Button>
			}
			description="Total and level, today against the daily cap, where the XP came from and every grant and take-back."
			title="Team XP"
		>
			<StaffXpDetail key={staff} self={staff === viewerId} userId={staff} />
		</StaffPage>
	);
}
