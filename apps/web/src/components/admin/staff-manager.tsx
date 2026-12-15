"use client";

import { highestRole } from "@hype/auth/role-rank";
import type { StaffMeta, StaffRow } from "@hype/contracts/admin";
import type { StaffList } from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SearchIcon, ShieldIcon, UserPlusIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Num } from "@/components/core/num";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";
import { FilterBar, SearchField, SortSelect } from "./kit/controls";
import { EmptyState, StaffPage, StatTile } from "./kit/surface";
import { useUrlFilters } from "./kit/use-url-filters";
import { LoadError, RowsSkeleton } from "./people/list-states";
import { ROLE_ENDING_DAYS, roleEnd } from "./people/people-format";
import { PlayerPicker } from "./people/player-picker";
import {
	filterTeam,
	sortTeam,
	TEAM_SORT_OPTIONS,
	teamSortOf,
} from "./people/team-filter";
import { TeamGroups } from "./people/team-groups";
import { StaffRoleDialog } from "./staff-role-dialog";

const STAFF_KEY = ["admin", "staff"] as const;

/** Search and order live in the address bar, like on the paged lists. */
const DEFAULTS = { q: "", sort: "name" };

interface Editing {
	current: StaffMeta | null;
	id: string;
	name: string;
}

const metaOf = (member: StaffRow): StaffMeta => ({
	expiresAt: member.expiresAt,
	flags: member.flags,
	nickname: member.nickname,
	role: highestRole(member.role),
});

/** Team (legacy manage.php): who is staff, what the role allows, when it ends. Root only. */
export function StaffManager({ viewerId }: { viewerId: string }) {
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
	const sort = teamSortOf(filters.sort);

	const { data, isPending, error, refetch } = useQuery({
		queryFn: () => api.get<StaffList>("/api/admin/staff"),
		queryKey: STAFF_KEY,
	});
	const refresh = () => queryClient.invalidateQueries({ queryKey: STAFF_KEY });
	const members = data?.items ?? [];
	const shown = useMemo(
		() => sortTeam(filterTeam(data?.items ?? [], text), sort),
		[data, text, sort]
	);
	const searching = text.trim() !== "";
	const endingSoon = members.filter(
		(m) => roleEnd(m.expiresAt).kind === "soon"
	).length;

	return (
		<StaffPage
			actions={
				<Button onClick={() => setPicking(true)}>
					<UserPlusIcon />
					Add member
				</Button>
			}
			description="Who is on the team, what each role allows and when it ends. A role that has ended is taken away by itself."
			title="Team"
		>
			{data ? (
				<div className="grid grid-cols-2 gap-3 md:max-w-xl">
					<StatTile
						hint="Owners, admins and moderators"
						label="Team size"
						value={<Num value={members.length} />}
					/>
					<StatTile
						hint={
							endingSoon > 0
								? "Extend the role, or let it end"
								: "No role ends soon"
						}
						label={`Ending within ${ROLE_ENDING_DAYS} days`}
						tone={endingSoon > 0 ? "attention" : "plain"}
						value={<Num value={endingSoon} />}
					/>
				</div>
			) : null}
			{members.length > 0 ? (
				<FilterBar>
					<SearchField
						label="Search the team"
						onChange={setText}
						placeholder="Name, nickname, SteamID or role"
						value={text}
					/>
					<SortSelect
						onChange={(next) => setFilters({ sort: next })}
						options={TEAM_SORT_OPTIONS}
						value={sort}
					/>
				</FilterBar>
			) : null}
			{isPending ? <RowsSkeleton rows={6} /> : null}
			{error && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the team"
				/>
			) : null}
			{data && members.length === 0 ? (
				<EmptyState
					action={<Button onClick={() => setPicking(true)}>Add member</Button>}
					hint="Nobody has a staff role. Add the first moderator."
					icon={ShieldIcon}
					title="No team yet"
				/>
			) : null}
			{members.length > 0 && shown.length === 0 ? (
				<EmptyState
					action={
						<Button onClick={() => setText("")} variant="outline">
							Clear the search
						</Button>
					}
					hint="Try a name, a nickname, a SteamID, or a role such as moderator."
					icon={SearchIcon}
					title="Nobody on the team matches"
				/>
			) : null}
			{shown.length > 0 ? (
				<TeamGroups
					members={shown}
					onEdit={(m) =>
						setEditing({ current: metaOf(m), id: m.id, name: m.name })
					}
					searching={searching}
					viewerId={viewerId}
				/>
			) : null}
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
						};
					}
					setEditing({ current, id: u.id, name: u.name });
				}}
				open={picking}
				viewerId={viewerId}
			/>
			{editing ? (
				<StaffRoleDialog
					current={editing.current}
					key={editing.id}
					onDone={refresh}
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
