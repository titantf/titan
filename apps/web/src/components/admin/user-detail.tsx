"use client";

import { hasRole, outranks } from "@hype/auth/role-rank";
import type { AdminUserDetail } from "@hype/contracts/admin";
import type { UnbanResponse } from "@hype/contracts/ban-reviews";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
	BanIcon,
	ChartColumnIcon,
	LogOutIcon,
	ShieldCheckIcon,
	ShieldIcon,
	TrophyIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRef, useState } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { CopyButton } from "@/components/core/copy-button";
import { CreditsIcon } from "@/components/core/currency-icon";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import { api, errorMessage } from "@/lib/api-client";
import { avatarAt } from "@/lib/avatar";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { BanDialog } from "./ban-dialog";
import { CreatorTagCard } from "./creator-tag-card";
import { RolePill, StatusPill } from "./kit/status-pill";
import { Panel, StatTile } from "./kit/surface";
import { ViewProfileButton } from "./kit/view-profile-button";
import { plusState } from "./people/people-format";
import { scopeText } from "./people/server-scope";
import { useServerChoices } from "./people/server-scope-picker";
import { StrikesPanel } from "./people/strikes-panel";
import { AboutPanel, StaffRolePanel } from "./people/user-detail-about";
import {
	BanHistoryPanel,
	currencyLabel,
	formatBalance,
	LedgerPanel,
	SessionsPanel,
	StaffActivityPanel,
} from "./people/user-detail-sections";
import { UserTicketsPanel } from "./people/user-tickets-panel";
import { RoleLevelsPanel } from "./role-levels-panel";
import { StaffRoleDialog } from "./staff-role-dialog";
import { BalanceDialog } from "./user-actions";

type Detail = AdminUserDetail;

/** Titan Plus as a pill in the header; nothing for players without it. */
function PlusPill({ profile }: { profile: Detail["profile"] }) {
	const plus = profile ? plusState(profile) : null;
	if (plus?.kind === "lifetime") {
		return <StatusPill tone="accent">Titan+ for life</StatusPill>;
	}
	if (plus?.kind === "active") {
		return <StatusPill tone="accent">Titan+</StatusPill>;
	}
	return null;
}

function BanPill({ data }: { data: Detail }) {
	if (data.user.banned) {
		return <StatusPill tone="bad">Banned</StatusPill>;
	}
	if (data.serverBan) {
		return <StatusPill tone="bad">Game ban</StatusPill>;
	}
	return <StatusPill>Active</StatusPill>;
}

function Identity({ data }: { data: Detail }) {
	const { user, profile } = data;
	const name = profile?.name || user.name;
	return (
		<div className="flex min-w-0 items-center gap-4">
			<Avatar className="size-16 shrink-0">
				<AvatarImage alt="" src={avatarAt(profile?.avatar || user.image, 64)} />
				<ClassAvatarFallback seed={name} />
			</Avatar>
			<div className="min-w-0 space-y-1.5">
				<h1 className="break-words font-display font-extrabold text-2xl leading-tight md:text-3xl">
					{name}
				</h1>
				<div className="flex flex-wrap items-center gap-1.5">
					<RolePill role={user.role} />
					<BanPill data={data} />
					<PlusPill profile={profile} />
				</div>
				{user.steamId ? (
					<div className="flex items-center gap-1 text-muted-foreground text-sm">
						<span className="tabular-nums">SteamID {user.steamId}</span>
						<CopyButton label="Copy SteamID" value={user.steamId} />
					</div>
				) : (
					<p className="text-muted-foreground text-sm">No SteamID</p>
				)}
			</div>
		</div>
	);
}

type DialogKind = "ban" | "balance" | "role";

/** Same rule as the API: admin+, never on yourself, only below your own role (root on anyone). */
const canEditCreator = (data: Detail, viewerRole: string, viewerId: string) =>
	viewerId !== data.user.id &&
	hasRole(viewerRole, "admin") &&
	(hasRole(viewerRole, "root") || outranks(viewerRole, data.user.role));

/**
 * Admin+: leave the account out of the season standings and rewards, or put
 * it back (#753), with a reason for the staff log.
 */
function SeasonExcludedButton({
	user,
	onDone,
}: {
	user: Detail["user"];
	onDone: () => void;
}) {
	const out = user.seasonExcluded;
	const toggle = useMutation({
		mutationFn: (reason: string) =>
			api.post(`/api/admin/users/${user.id}/season-excluded`, {
				excluded: !out,
				reason,
			}),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: () => {
			toast.success(
				out
					? "Back in the season standings"
					: "Left out of the season standings"
			);
			onDone();
		},
	});
	const label = out ? "Put back in seasons" : "Leave out of seasons";
	return (
		<ReasonDialog
			confirmLabel={label}
			description={
				out
					? "This account is ranked on the season boards again and can be paid a top 100 place at the next freeze."
					: "For staff automation accounts. This account leaves the season boards, gets no season rank or rank badge and is never paid a top 100 place, so the next player moves up. It keeps its season XP and level."
			}
			onConfirm={(reason) => toggle.mutate(reason)}
			title={
				out
					? `Put ${user.name} back in the seasons?`
					: `Leave ${user.name} out of the seasons?`
			}
			trigger={<Button disabled={toggle.isPending} variant="outline" />}
		>
			<TrophyIcon />
			{label}
		</ReasonDialog>
	);
}

function ActionsBar({
	data,
	viewerRole,
	viewerId,
	onDialog,
	onDone,
}: {
	data: Detail;
	viewerRole: string;
	viewerId: string;
	onDialog: (kind: DialogKind) => void;
	onDone: () => void;
}) {
	const { user } = data;
	const { id } = user;
	const isSelf = viewerId === id;
	const canModerate =
		!isSelf && (hasRole(viewerRole, "root") || outranks(viewerRole, user.role));
	const isRoot = hasRole(viewerRole, "root");
	// A game-only ban (chosen servers) leaves the website open: Unban lifts
	// it, Ban can still widen it to every server.
	const banned = user.banned || !!data.serverBan;
	const setDialog = onDialog;
	const unban = useMutation({
		mutationFn: (reason: string) =>
			api.post<UnbanResponse>(`/api/admin/users/${id}/unban`, { reason }),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (res) => {
			if (res.pending) {
				toast.success("Sent to a staff vote", {
					description:
						"The ban stays until enough staff vote to lift it. Follow it under Ban reviews.",
				});
			} else {
				toast.success("Player unbanned");
			}
			onDone();
		},
	});
	const revoke = useMutation({
		mutationFn: (reason: string) =>
			api.post(`/api/admin/users/${id}/revoke-sessions`, { reason }),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: () => {
			toast.success("Signed out everywhere");
			onDone();
		},
	});
	// Ban ↔ Unban replace each other: keep keyboard focus on the toggle.
	const actionsRef = useRef<HTMLDivElement>(null);
	useRefocusOnChange(banned, () =>
		actionsRef.current?.querySelector<HTMLElement>("[data-ban-toggle]")
	);
	return (
		<div className="flex flex-wrap gap-2" ref={actionsRef}>
			<ViewProfileButton steamId={user.steamId} />
			{user.steamId ? (
				<Button
					nativeButton={false}
					render={<Link href={`/insights?player=${user.steamId}` as Route} />}
					variant="outline"
				>
					<ChartColumnIcon />
					Insights
				</Button>
			) : null}
			{canModerate && !user.banned ? (
				<Button
					data-ban-toggle
					onClick={() => setDialog("ban")}
					variant="destructive"
				>
					<BanIcon />
					Ban
				</Button>
			) : null}
			{canModerate && banned ? (
				<ReasonDialog
					confirmLabel="Unban"
					description={
						isRoot
							? "Lifts every active ban of this player, website and in-game, now. An open staff vote ends as your decision, and all staff are told."
							: "Lifts the bans you issued now. A ban someone else issued goes to a staff vote instead: enough staff must agree to lift it."
					}
					onConfirm={(reason) => unban.mutate(reason)}
					title={`Unban ${user.name}?`}
					trigger={
						<Button
							data-ban-toggle
							disabled={unban.isPending}
							variant="outline"
						/>
					}
				>
					<ShieldCheckIcon />
					Unban
				</ReasonDialog>
			) : null}
			{canModerate && hasRole(viewerRole, "admin") ? (
				<ReasonDialog
					confirmLabel="Sign out everywhere"
					description="Ends every website and app session of this player. They can sign in again."
					destructive
					onConfirm={(reason) => revoke.mutate(reason)}
					title={`Sign ${user.name} out everywhere?`}
					trigger={<Button disabled={revoke.isPending} variant="outline" />}
				>
					<LogOutIcon />
					Sign out everywhere
				</ReasonDialog>
			) : null}
			{hasRole(viewerRole, "admin") ? (
				<SeasonExcludedButton onDone={onDone} user={user} />
			) : null}
			{isRoot ? (
				<Button onClick={() => setDialog("balance")} variant="outline">
					<CreditsIcon />
					Adjust balance
				</Button>
			) : null}
			{isRoot && !isSelf ? (
				<Button onClick={() => setDialog("role")} variant="outline">
					<ShieldIcon />
					{data.staff || user.role !== "user" ? "Edit role" : "Make staff"}
				</Button>
			) : null}
		</div>
	);
}

function BanNotice({ data }: { data: Detail }) {
	const { serverBan, user } = data;
	const choices = useServerChoices(!user.banned && !!serverBan);
	if (user.banned) {
		return (
			<BanBox
				reason={user.banReason}
				title={
					user.banExpires
						? `Banned until ${formatViewerDateTime(user.banExpires)}`
						: "Banned for good"
				}
			/>
		);
	}
	if (!serverBan) {
		return null;
	}
	const where = scopeText(serverBan.servers, choices.data).toLowerCase();
	return (
		<BanBox
			reason={serverBan.reason}
			title={
				serverBan.expiresAt
					? `Banned on ${where} until ${formatViewerDateTime(serverBan.expiresAt)}`
					: `Banned on ${where} for good`
			}
		/>
	);
}

/** Shown while staff leave the account out of the season standings (#753). */
function SeasonExcludedNotice({ user }: { user: Detail["user"] }) {
	if (!user.seasonExcluded) {
		return null;
	}
	return (
		<div className="rounded-xl bg-muted p-4 text-sm" role="status">
			<p className="font-semibold">Left out of season standings and rewards</p>
			<p className="mt-1 break-words text-muted-foreground">
				{user.seasonExcludedReason
					? `Reason: ${user.seasonExcludedReason}`
					: "No reason was given."}{" "}
				Season XP and level are kept.
			</p>
		</div>
	);
}

function BanBox({ reason, title }: { reason?: string | null; title: string }) {
	return (
		<div className="rounded-xl bg-destructive/12 p-4 text-sm" role="status">
			<p className="font-semibold text-destructive">{title}</p>
			<p className="mt-1 break-words">
				{reason ? `Reason: ${reason}` : "No reason was given."}
			</p>
		</div>
	);
}

function roleDialogCurrent(data: Detail) {
	if (data.staff) {
		return data.staff;
	}
	return data.user.role === "user"
		? null
		: {
				expiresAt: null,
				flags: "",
				nickname: "",
				role: data.user.role,
				servers: ["*"],
			};
}

export function UserDetail({
	initial,
	viewerRole,
	viewerId,
}: {
	initial: AdminUserDetail;
	viewerRole: string;
	viewerId: string;
}) {
	const { id } = initial.user;
	const { data, refetch } = useQuery({
		initialData: initial,
		queryFn: () => api.get<AdminUserDetail>(`/api/admin/users/${id}`),
		queryKey: ["admin", "user", id],
	});
	const [dialog, setDialog] = useState<DialogKind | null>(null);
	const onDone = () => {
		refetch();
	};
	const { user, profile } = data;

	return (
		<div className="space-y-5">
			<Panel className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
				<Identity data={data} />
				<ActionsBar
					data={data}
					onDialog={setDialog}
					onDone={onDone}
					viewerId={viewerId}
					viewerRole={viewerRole}
				/>
			</Panel>
			<BanNotice data={data} />
			<SeasonExcludedNotice user={user} />
			<div className="grid grid-cols-2 gap-3 md:grid-cols-3">
				{Object.entries(data.balances).map(([currency, amount]) => (
					<StatTile
						key={currency}
						label={currencyLabel(currency)}
						value={formatBalance(currency, amount)}
					/>
				))}
			</div>
			<AboutPanel data={data} />
			<StaffRolePanel data={data} />
			<CreatorTagCard
				canEdit={canEditCreator(data, viewerRole, viewerId)}
				userId={id}
			/>
			<RoleLevelsPanel
				canEdit={hasRole(viewerRole, "root") && viewerId !== id}
				userId={id}
				userName={profile?.name || user.name}
			/>
			<LedgerPanel
				data={data}
				fullLedger={
					hasRole(viewerRole, "admin")
						? `/admin/commerce/ledger/${id}`
						: undefined
				}
			/>
			{hasRole(viewerRole, "admin") ? (
				<UserTicketsPanel name={profile?.name || user.name} userId={id} />
			) : null}
			<StrikesPanel
				name={profile?.name || user.name}
				staff={hasRole(user.role, "mod")}
				userId={id}
			/>
			<BanHistoryPanel data={data} />
			<SessionsPanel data={data} />
			<StaffActivityPanel data={data} />
			<BanDialog
				onDone={onDone}
				onOpenChange={(o) => setDialog(o ? "ban" : null)}
				open={dialog === "ban"}
				userId={id}
			/>
			<BalanceDialog
				onDone={onDone}
				onOpenChange={(o) => setDialog(o ? "balance" : null)}
				open={dialog === "balance"}
				userId={id}
				userName={profile?.name || user.name}
			/>
			{dialog === "role" ? (
				<StaffRoleDialog
					current={roleDialogCurrent(data)}
					onDone={onDone}
					onOpenChange={(o) => setDialog(o ? "role" : null)}
					open
					userId={id}
					userName={profile?.name || user.name}
				/>
			) : null}
		</div>
	);
}
