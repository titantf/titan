"use client";

// Accept or decline a staff application on its page, and give the role that
// goes with it in the same go (#2067). Accepting records the decision; the
// role is given in the role window of the player's staff page, which owners
// confirm there. Closing it leaves an accepted application that says so.
import { hasRole } from "@hype/auth/role-rank";
import type { AdminUserDetail } from "@hype/contracts/admin";
import type { ApplicationDetail } from "@hype/contracts/admin-applications";
import { CARD_DESIGNER_POSITION } from "@hype/contracts/card-designer-position";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import {
	roleDialogCurrent,
	type Viewer,
} from "@/components/admin/people/player-actions";
import { ConfirmButton } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { isUndecided, missingRole, positionText } from "./application-text";
import { APPLICATIONS_KEY, useUpdateApplication } from "./use-applications";

/* The role window is a chunk of its own, loaded when an owner opens it. */
const StaffRoleDialog = dynamic(
	() =>
		import("@/components/admin/staff-role-dialog").then(
			(m) => m.StaffRoleDialog
		),
	{ ssr: false }
);

interface GiveRole {
	/** Only owners give roles, and nobody their own (the API checks the same). */
	allowed: boolean;
	busy: boolean;
	start: () => void;
	/** The role window, while it is open. */
	window: ReactNode;
}

/** Opens the role window with the applicant and the role they applied for. */
export function useGiveRole(
	application: ApplicationDetail,
	viewer: Viewer
): GiveRole {
	const { applicant, position } = application;
	const client = useQueryClient();
	const router = useRouter();
	const [player, setPlayer] = useState<AdminUserDetail | null>(null);
	const refresh = () => {
		client.invalidateQueries({ queryKey: APPLICATIONS_KEY });
		router.refresh();
	};
	const role = missingRole({ applicant, position, status: "accepted" });
	// The window starts from the role they have now, not from an old copy.
	const load = useMutation({
		mutationFn: () =>
			api.get<AdminUserDetail>(`/api/admin/users/${applicant.id}`),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not open the role window")),
		onSuccess: (detail) => {
			if (role && hasRole(detail.user.role, role)) {
				toast.success(`${applicant.name} has the role already`);
				refresh();
			} else {
				setPlayer(detail);
			}
		},
	});
	return {
		allowed: hasRole(viewer.role, "root") && viewer.id !== applicant.id,
		busy: load.isPending,
		start: () => load.mutate(),
		window:
			player && role ? (
				<StaffRoleDialog
					current={roleDialogCurrent(player)}
					initialRole={role}
					onDone={refresh}
					onOpenChange={() => setPlayer(null)}
					open
					userId={applicant.id}
					userName={applicant.name}
				/>
			) : null,
	};
}

/** What Accept does, for its confirmation. */
function acceptText(application: ApplicationDetail, canGive: boolean): string {
	const { applicant, position } = application;
	if (!missingRole({ applicant, position, status: "accepted" })) {
		return "Records the decision. Logged in the staff log.";
	}
	return canGive
		? `Records the decision, then opens the role window for ${applicant.name} with ${positionText(position)} picked. The role counts once you save it there.`
		: `Records the decision. ${applicant.name} gets the ${positionText(position)} role when an owner gives it.`;
}

/** "Accept" and "Decline", while staff still have to decide. */
export function DecisionButtons({
	application,
	give,
}: {
	application: ApplicationDetail;
	give: GiveRole;
}) {
	const router = useRouter();
	const { applicant, id, position } = application;
	const role = missingRole({ applicant, position, status: "accepted" });
	const accept = useUpdateApplication(id, () => {
		toast.success("Application accepted.");
		router.refresh();
		if (role && give.allowed) {
			give.start();
		}
	});
	const decline = useUpdateApplication(id, () => {
		toast.success("Application declined.");
		router.refresh();
	});
	if (!isUndecided(application)) {
		return null;
	}
	// A card designer is accepted in the panel below, which gives the title
	// and sends the brief.
	const ownPanel =
		position === CARD_DESIGNER_POSITION && application.ticketNumber !== null;
	const busy = accept.isPending || decline.isPending;
	return (
		// On a phone the two share a row of their own, as tall as a thumb needs.
		<div className="flex gap-2 max-sm:w-full">
			{ownPanel ? null : (
				<ConfirmButton
					busy={accept.isPending}
					className="max-sm:h-11 max-sm:flex-1"
					confirmLabel="Accept"
					description={acceptText(application, give.allowed)}
					disabled={busy}
					onConfirm={() =>
						accept.mutate({ status: "accepted", undecided: true })
					}
					size="default"
					title={`Accept the application of ${applicant.name}?`}
					variant="default"
				>
					Accept
				</ConfirmButton>
			)}
			<ConfirmButton
				busy={decline.isPending}
				className="max-sm:h-11 max-sm:flex-1"
				confirmLabel="Decline"
				description="Records the decision. No message is sent: reply in the conversation below to tell them why. Logged in the staff log."
				destructive
				disabled={busy}
				onConfirm={() =>
					decline.mutate({ status: "rejected", undecided: true })
				}
				size="default"
				title={`Decline the application of ${applicant.name}?`}
				variant="outline"
			>
				Decline
			</ConfirmButton>
		</div>
	);
}

/** An accepted application whose player does not have the role yet. */
export function RoleMissingNotice({
	application,
	give,
}: {
	application: ApplicationDetail;
	give: GiveRole;
}) {
	if (!missingRole(application)) {
		return null;
	}
	const role = positionText(application.position);
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning/10 p-3 text-sm">
			<p className="min-w-0">
				Accepted, but {application.applicant.name} does not have the {role} role
				yet.
				{give.allowed ? null : " An owner gives it."}
			</p>
			{give.allowed ? (
				<Button busy={give.busy} onClick={give.start}>
					Give the role
				</Button>
			) : null}
		</div>
	);
}
