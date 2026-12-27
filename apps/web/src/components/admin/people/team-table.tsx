"use client";

import { highestRole } from "@hype/auth/role-rank";
import type { TeamMember } from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { ChevronRightIcon, PencilIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Person } from "@/components/admin/kit/person";
import { RolePill } from "@/components/admin/kit/status-pill";
import { Panel } from "@/components/admin/kit/surface";
import { Num } from "@/components/core/num";

import { ROLE_ENDING_DAYS, roleEnd } from "./people-format";
import {
	GameRights,
	memberSub,
	RoleEnds,
	TeamLevel,
	TwoStep,
} from "./team-cells";
import { TwoStepReset } from "./two-step-reset";

interface TeamTableProps {
	/** Shows what an owner manages: game rights, the end of a role, edit. */
	canManage: boolean;
	/** One staff member's XP and history. */
	hrefOf: (userId: string) => Route;
	members: TeamMember[];
	onEdit: (member: TeamMember) => void;
	viewerId: string;
}

type RowsProps = TeamTableProps & { twoStep: boolean };

/** XP today against the daily cap. */
function Today({ today }: { today: TeamMember["today"] }) {
	return (
		<>
			<Num value={today.xp} />
			<span className="text-muted-foreground">
				{" / "}
				<Num value={today.cap} />
			</span>
		</>
	);
}

/** Where every column fits: one row per staff member. */
function Rows({
	canManage,
	hrefOf,
	members,
	onEdit,
	twoStep,
	viewerId,
}: RowsProps) {
	return (
		<Table aria-label="Team">
			<TableHeader>
				<TableRow>
					<TableHead className="pl-4">Member</TableHead>
					<TableHead>Role</TableHead>
					<TableHead className="w-52">Rank and level</TableHead>
					<TableHead className="text-right">XP</TableHead>
					<TableHead className="text-right">XP today</TableHead>
					{canManage ? (
						<>
							<TableHead className="hidden xl:table-cell">
								On the game servers
							</TableHead>
							{twoStep ? <TableHead>Two-step</TableHead> : null}
							<TableHead>Role ends</TableHead>
						</>
					) : null}
					<TableHead className="w-28 pr-3">
						<span className="sr-only">Actions</span>
					</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{members.map((m) => (
					<TableRow key={m.id}>
						<TableCell className="pl-4">
							<Person
								avatar={m.image}
								className="max-w-60"
								id={m.id}
								name={m.name}
								steamId={m.steamId}
								sub={memberSub(m, viewerId)}
							/>
						</TableCell>
						<TableCell>
							<RolePill role={highestRole(m.role)} />
						</TableCell>
						<TableCell>
							<TeamLevel member={m} />
						</TableCell>
						<TableCell className="text-right font-medium tabular-nums">
							<Num value={m.xp} />
						</TableCell>
						<TableCell className="text-right tabular-nums">
							<Today today={m.today} />
						</TableCell>
						{canManage ? (
							<>
								<TableCell className="hidden xl:table-cell">
									{m.grant ? <GameRights {...m.grant} short /> : null}
								</TableCell>
								{twoStep ? (
									<TableCell>
										<TwoStep on={m.grant?.twoStep === true} />
									</TableCell>
								) : null}
								<TableCell>
									<RoleEnds expiresAt={m.grant?.expiresAt ?? null} />
								</TableCell>
							</>
						) : null}
						<TableCell className="pr-3">
							<div className="flex justify-end gap-1">
								{canManage && m.id !== viewerId ? (
									<Button
										aria-label={`Edit the role of ${m.name}`}
										onClick={() => onEdit(m)}
										size="icon-sm"
										variant="ghost"
									>
										<PencilIcon />
									</Button>
								) : null}
								<TwoStepReset
									canManage={canManage}
									compact
									member={m}
									viewerId={viewerId}
								/>
								<Button
									aria-label={`Team XP of ${m.name}`}
									nativeButton={false}
									render={<Link href={hrefOf(m.id)} />}
									size="icon-sm"
									variant="ghost"
								>
									<ChevronRightIcon />
								</Button>
							</div>
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

/** One named fact of a card. */
function Fact({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="min-w-0">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="text-sm tabular-nums">{children}</dd>
		</div>
	);
}

/** Where the columns do not fit: the same rows as compact cards. */
function Cards({
	canManage,
	hrefOf,
	members,
	onEdit,
	twoStep,
	viewerId,
}: RowsProps) {
	return (
		<ul
			aria-label="Team"
			className="grid @2xl:grid-cols-2 grid-cols-1 gap-2 p-2"
		>
			{members.map((m) => (
				<li className="min-w-0 space-y-3 rounded-lg bg-tint p-3" key={m.id}>
					<div className="flex items-start justify-between gap-2">
						<Person
							avatar={m.image}
							className="max-w-none"
							fullName
							id={m.id}
							name={m.name}
							steamId={m.steamId}
							sub={memberSub(m, viewerId)}
						/>
						<RolePill role={highestRole(m.role)} />
					</div>
					<TeamLevel member={m} />
					<dl className="grid grid-cols-2 gap-x-3 gap-y-2">
						<Fact label="XP">
							<Num value={m.xp} />
						</Fact>
						<Fact label="XP today">
							<Today today={m.today} />
						</Fact>
						{m.grant ? (
							<>
								<Fact label="Role ends">
									<RoleEnds expiresAt={m.grant.expiresAt} />
								</Fact>
								{twoStep ? (
									<Fact label="Two-step sign-in">
										<TwoStep on={m.grant.twoStep === true} />
									</Fact>
								) : null}
								<div className="col-span-2">
									<Fact label="On the game servers">
										<GameRights {...m.grant} />
									</Fact>
								</div>
							</>
						) : null}
					</dl>
					<div className="flex gap-2">
						<Button
							className="h-10 flex-1"
							nativeButton={false}
							render={<Link href={hrefOf(m.id)} />}
							variant="secondary"
						>
							XP history
						</Button>
						{canManage && m.id !== viewerId ? (
							<Button
								className="h-10 flex-1"
								onClick={() => onEdit(m)}
								variant="secondary"
							>
								<PencilIcon />
								Edit role
							</Button>
						) : null}
					</div>
					<TwoStepReset canManage={canManage} member={m} viewerId={viewerId} />
				</li>
			))}
		</ul>
	);
}

/**
 * The team in one table (#1333): who, role, rank and level, XP, and for an
 * owner the game server rights and when the role ends. `members` arrive
 * filtered and sorted; the header line counts what is shown.
 */
export function TeamTable(props: TeamTableProps) {
	const { canManage, members } = props;
	// The column waits for the server to know it (#484).
	const twoStep = members.some((m) => m.grant?.twoStep !== undefined);
	const today = members.reduce((sum, m) => sum + m.today.xp, 0);
	const ending = members.filter(
		(m) => m.grant && roleEnd(m.grant.expiresAt).kind === "soon"
	).length;
	return (
		<Panel flush>
			<p className="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-3 pb-1 text-muted-foreground text-sm tabular-nums">
				<span>
					<Num value={members.length} />{" "}
					{members.length === 1 ? "person" : "people"}
				</span>
				<span>
					<Num suffix=" XP" value={today} /> today
				</span>
				{canManage && ending > 0 ? (
					<span className="text-warning">
						<Num value={ending} /> {ending === 1 ? "role ends" : "roles end"}{" "}
						within {ROLE_ENDING_DAYS} days
					</span>
				) : null}
			</p>
			<div className="@container">
				<div className="hidden @5xl:block">
					<Rows {...props} twoStep={twoStep} />
				</div>
				<div className="@5xl:hidden">
					<Cards {...props} twoStep={twoStep} />
				</div>
			</div>
		</Panel>
	);
}
