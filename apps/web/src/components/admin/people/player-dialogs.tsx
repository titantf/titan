"use client";

import type { AdminUserDetail } from "@hype/contracts/admin";
import type { UnbanResponse } from "@hype/contracts/ban-reviews";
import { useMutation } from "@tanstack/react-query";
import { useId } from "react";

import { BanDialog } from "@/components/admin/ban-dialog";
import { StaffRoleDialog } from "@/components/admin/staff-role-dialog";
import { BalanceDialog } from "@/components/admin/user-actions";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { MoveAccountDialog } from "./move-account-dialog";
import { plusState } from "./people-format";
import { type PlayerAction, roleDialogCurrent } from "./player-actions";
import { PlusGrantDialog } from "./plus-grant-dialog";
import { EndDialog } from "./subscriber-parts";

interface DialogProps {
	data: AdminUserDetail;
	onClose: () => void;
	onDone: () => void;
	open: boolean;
}

/** Runs one staff action with its reason and says how it went. */
function useReasonAction<T>(
	send: (reason: string) => Promise<T>,
	onSuccess: (result: T) => void
) {
	const id = useId();
	return useMutation({
		mutationFn: send,
		onError: (e) => toast.error(errorMessage(e)),
		// The dialog may be closed before the answer: say that it runs (#1533).
		onMutate: () => {
			toast.loading("Saving", { id });
		},
		onSettled: () => {
			toast.dismiss(id);
		},
		onSuccess,
	});
}

function UnbanDialog({
	data,
	isRoot,
	onClose,
	onDone,
	open,
}: DialogProps & { isRoot: boolean }) {
	const { id, name } = data.user;
	const unban = useReasonAction(
		(reason) =>
			api.post<UnbanResponse>(`/api/admin/users/${id}/unban`, { reason }),
		(res) => {
			if (res.pending) {
				toast.success("Sent to a staff vote", {
					description:
						"The ban stays until enough staff vote to lift it. Follow it under Ban votes.",
				});
			} else {
				toast.success("Player unbanned");
			}
			onDone();
		}
	);
	return (
		<ReasonDialog
			confirmLabel="Unban"
			description={
				isRoot
					? "Lifts every active ban of this player, website and in-game, now. An open staff vote ends as your decision, and all staff are told."
					: "Lifts the bans you issued now. A ban someone else issued goes to a staff vote instead: enough staff must agree to lift it."
			}
			onConfirm={(reason) => unban.mutateAsync(reason)}
			onOpenChange={onClose}
			open={open}
			title={`Unban ${name}?`}
		/>
	);
}

function SignOutDialog({ data, onClose, onDone, open }: DialogProps) {
	const { id, name } = data.user;
	const revoke = useReasonAction(
		(reason) => api.post(`/api/admin/users/${id}/revoke-sessions`, { reason }),
		() => {
			toast.success("Signed out everywhere");
			onDone();
		}
	);
	return (
		<ReasonDialog
			confirmLabel="Sign out everywhere"
			description="Ends every website and app session of this player. They can sign in again."
			destructive
			onConfirm={(reason) => revoke.mutateAsync(reason)}
			onOpenChange={onClose}
			open={open}
			title={`Sign ${name} out everywhere?`}
		/>
	);
}

/**
 * Admin+: leave the account out of the season standings and rewards, or put
 * it back (#753), with a reason for the staff log.
 */
function SeasonDialog({ data, onClose, onDone, open }: DialogProps) {
	const { id, name, seasonExcluded: out } = data.user;
	const toggle = useReasonAction(
		(reason) =>
			api.post(`/api/admin/users/${id}/season-excluded`, {
				excluded: !out,
				reason,
			}),
		() => {
			toast.success(
				out
					? "Back in the season standings"
					: "Left out of the season standings"
			);
			onDone();
		}
	);
	return (
		<ReasonDialog
			confirmLabel={out ? "Put back in seasons" : "Leave out of seasons"}
			description={
				out
					? "This account is ranked on the season boards again and can be paid a top 100 place at the next freeze."
					: "For staff automation accounts. This account leaves the season boards, gets no season rank or rank badge and is never paid a top 100 place, so the next player moves up. It keeps its season XP and level."
			}
			onConfirm={(reason) => toggle.mutateAsync(reason)}
			onOpenChange={onClose}
			open={open}
			title={
				out
					? `Put ${name} back in the seasons?`
					: `Leave ${name} out of the seasons?`
			}
		/>
	);
}

/**
 * The dialogs behind the actions of a player's staff page: one is open at a
 * time. On a phone each opens as a bottom drawer.
 */
export function PlayerDialogs({
	action,
	data,
	isRoot,
	name,
	onClose,
	onDone,
}: {
	action: PlayerAction | null;
	data: AdminUserDetail;
	isRoot: boolean;
	name: string;
	onClose: () => void;
	onDone: () => void;
}) {
	const { profile, user } = data;
	const { id } = user;
	const plus = profile ? plusState(profile) : null;
	const shared = { data, onClose, onDone };
	return (
		<>
			<BanDialog
				onDone={onDone}
				onOpenChange={onClose}
				open={action === "ban"}
				userId={id}
			/>
			<UnbanDialog {...shared} isRoot={isRoot} open={action === "unban"} />
			<SignOutDialog {...shared} open={action === "sign-out"} />
			<SeasonDialog {...shared} open={action === "season"} />
			<BalanceDialog
				isRoot={isRoot}
				onDone={onDone}
				onOpenChange={onClose}
				open={action === "balance"}
				userId={id}
				userName={name}
			/>
			<EndDialog
				onClose={onClose}
				onDone={onDone}
				open={action === "end-plus"}
				row={{ id, lifetime: plus?.kind === "lifetime", name }}
			/>
			{action === "grant-plus" ? (
				<PlusGrantDialog
					currentEnd={plus?.kind === "active" ? plus.until : null}
					name={name}
					onDone={onDone}
					onOpenChange={onClose}
					open
					userId={id}
				/>
			) : null}
			{action === "move" ? (
				<MoveAccountDialog
					name={name}
					onDone={onDone}
					onOpenChange={onClose}
					open
					userId={id}
				/>
			) : null}
			{action === "role" ? (
				<StaffRoleDialog
					current={roleDialogCurrent(data)}
					onDone={onDone}
					onOpenChange={onClose}
					open
					userId={id}
					userName={name}
				/>
			) : null}
		</>
	);
}
