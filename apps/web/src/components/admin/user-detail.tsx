"use client";

import { hasRole, outranks } from "@hype/auth/role-rank";
import type { AdminUserDetail } from "@hype/contracts/admin";
import type { UnbanResponse } from "@hype/contracts/ban-reviews";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BanIcon, LogOutIcon, ShieldCheckIcon, ShieldIcon } from "lucide-react";
import { useRef, useState } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { CopyButton } from "@/components/core/copy-button";
import { CreditsIcon } from "@/components/core/currency-icon";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import { api, errorMessage } from "@/lib/api-client";
import { smallAvatar } from "@/lib/avatar";
import { toast } from "@/lib/toast";
import { formatUtcDateTime } from "@/lib/utc";

import { CreatorTagCard } from "./creator-tag-card";
import { RolePill, StatusPill } from "./kit/status-pill";
import { Panel, StatTile } from "./kit/surface";
import { plusState } from "./people/people-format";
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
import { StaffRoleDialog } from "./staff-role-dialog";
import { BalanceDialog, BanDialog } from "./user-actions";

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

function Identity({ data }: { data: Detail }) {
	const { user, profile } = data;
	const name = profile?.name || user.name;
	return (
		<div className="flex min-w-0 items-center gap-4">
			<Avatar className="size-16 shrink-0">
				<AvatarImage alt="" src={smallAvatar(profile?.avatar || user.image)} />
				<ClassAvatarFallback seed={name} />
			</Avatar>
			<div className="min-w-0 space-y-1.5">
				<h1 className="break-words font-display font-extrabold text-2xl leading-tight md:text-3xl">
					{name}
				</h1>
				<div className="flex flex-wrap items-center gap-1.5">
					<RolePill role={user.role} />
					{user.banned ? (
						<StatusPill tone="bad">Banned</StatusPill>
					) : (
						<StatusPill>Active</StatusPill>
					)}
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
	useRefocusOnChange(user.banned, () =>
		actionsRef.current?.querySelector<HTMLElement>("[data-ban-toggle]")
	);
	return (
		<div className="flex flex-wrap gap-2" ref={actionsRef}>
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
			{canModerate && user.banned ? (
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

function BanNotice({ user }: { user: Detail["user"] }) {
	if (!user.banned) {
		return null;
	}
	return (
		<div className="rounded-xl bg-destructive/12 p-4 text-sm" role="status">
			<p className="font-semibold text-destructive">
				{user.banExpires
					? `Banned until ${formatUtcDateTime(user.banExpires)}`
					: "Banned for good"}
			</p>
			<p className="mt-1 break-words">
				{user.banReason ? `Reason: ${user.banReason}` : "No reason was given."}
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
		: { expiresAt: null, flags: "", nickname: "", role: data.user.role };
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
			<BanNotice user={user} />
			<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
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
