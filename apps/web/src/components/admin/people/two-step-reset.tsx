"use client";

import { highestRole } from "@hype/auth/role-rank";
import type { TeamMember } from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldOffIcon } from "lucide-react";

import { TEAM_KEY } from "@/components/admin-xp/queries";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api, errorMessage } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

/**
 * Resets a staff member's two-step sign-in after a lost phone (#484). Owners
 * only, with a reason, and it asks for the owner's own second step every
 * time. Draws nothing for yourself, for an owner (that is a step on the
 * server), and for a member who has nothing set up: they do that themselves.
 */
export function TwoStepReset({
	canManage,
	compact = false,
	member,
	viewerId,
}: {
	canManage: boolean;
	/** The table's icon button; else a full-width button with words. */
	compact?: boolean;
	member: TeamMember;
	viewerId: string;
}) {
	const queryClient = useQueryClient();
	const short = `Reset the two-step sign-in of ${member.name}`;
	const reset = useMutation({
		mutationFn: (reason: string) =>
			api.post(`/api/admin/staff/${member.id}/two-step/reset`, { reason }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success(`Two-step sign-in of ${member.name} is reset`);
			changeLists<TeamMember>(
				queryClient,
				TEAM_KEY,
				({ id }) => id === member.id,
				(row) => ({
					...row,
					grant: row.grant && { ...row.grant, twoStep: false },
				})
			);
			queryClient.invalidateQueries({ queryKey: TEAM_KEY });
		},
	});
	const possible =
		canManage &&
		member.id !== viewerId &&
		member.grant?.twoStep === true &&
		highestRole(member.role) !== "root";
	if (!possible) {
		return null;
	}
	return (
		<ReasonDialog
			confirmLabel="Reset"
			description="First make sure it is really them asking, for example in a voice call. Their app, passkeys and recovery codes stop working, and they are signed out everywhere. They set it up again when they next open a staff page."
			destructive
			onConfirm={(reason) => reset.mutateAsync(reason)}
			title={`${short}?`}
			trigger={
				compact ? (
					<Button
						aria-label={short}
						busy={reset.isPending}
						size="icon-sm"
						variant="ghost"
					/>
				) : (
					<Button
						busy={reset.isPending}
						className="h-10 w-full"
						variant="secondary"
					/>
				)
			}
		>
			<ShieldOffIcon />
			{compact ? null : "Reset two-step sign-in"}
		</ReasonDialog>
	);
}
