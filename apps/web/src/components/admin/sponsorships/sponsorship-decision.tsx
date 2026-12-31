"use client";

// Approve or reject a creator video, on its card and its page (#2002).
import type { SponsorshipDetail } from "@hype/contracts/admin-sponsorships";
import { Button } from "@hype/ui/components/button";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { SponsorshipReviewPanel } from "@/components/support/sponsorship-review";
import { toast } from "@/lib/toast";

import { useUpdateSponsorship } from "./use-sponsorships";

interface DecisionProps {
	onDecided: () => void;
	sponsorship: SponsorshipDetail;
}

/** Approving is part of the request; without its conversation only Reject is left. */
export function SponsorshipDecision({ onDecided, sponsorship }: DecisionProps) {
	const { sponsor, status, ticketNumber } = sponsorship;
	const reject =
		status === "pending" ? (
			<RejectButton onDecided={onDecided} sponsorship={sponsorship} />
		) : null;
	return ticketNumber === null ? (
		reject
	) : (
		<SponsorshipReviewPanel
			actions={reject}
			brief
			number={ticketNumber}
			onApproved={onDecided}
			owner={sponsor.name}
		/>
	);
}

function RejectButton({ onDecided, sponsorship }: DecisionProps) {
	const { id, sponsor } = sponsorship;
	const reject = useUpdateSponsorship(id, () => {
		toast.success("Rejected.");
		onDecided();
	});
	return (
		<ConfirmDialog
			confirmLabel="Reject video"
			description={`${sponsor.name} gets no YouTuber tag and no message about it: reply in the conversation to say why. You can still approve it later. Logged in the staff log.`}
			destructive
			onConfirm={() => reject.mutate({ status: "rejected" })}
			title={`Reject the video of ${sponsor.name}?`}
			trigger={<Button busy={reject.isPending} size="sm" variant="outline" />}
		>
			Reject
		</ConfirmDialog>
	);
}
