"use client";

// Actions on a job page: the author's cancel (confirmed, nobody holding a
// run) and the report button every signed-in player has.
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { FlagIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { Credits } from "@/components/core/num";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { ApiError, api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";

export function CancelJobButton({
	escrowCents,
	id,
}: {
	escrowCents: number;
	id: string;
}) {
	const router = useRouter();
	const cancel = useMutation({
		mutationFn: () =>
			api.post<{ refundedCents: number }>(`/api/player-contracts/${id}/cancel`),
		onError: (error) =>
			toast.error(
				error instanceof ApiError ? error.message : "Could not cancel"
			),
		onSuccess: (res) => {
			toast.success(
				`Cancelled. ${formatCredits(res.refundedCents)} came back to you.`,
				{ icon: creditsToastIcon }
			);
			router.refresh();
		},
	});
	return (
		<Dialog>
			<DialogTrigger render={<Button variant="secondary" />}>
				Cancel job
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Cancel this job?</DialogTitle>
					<DialogDescription>
						It leaves the board at once and the unpaid{" "}
						<Credits cents={escrowCents} /> comes back to you. The listing fee
						is kept.
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<DialogClose render={<Button variant="ghost" />}>Keep it</DialogClose>
					<Button
						disabled={cancel.isPending}
						onClick={() => cancel.mutate()}
						variant="destructive"
					>
						Cancel job
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

export function ReportJobButton({ id }: { id: string }) {
	return (
		<ReportContentDialog
			targetId={id}
			trigger={<Button size="sm" variant="ghost" />}
			type="contract"
		>
			<FlagIcon />
			Report
		</ReportContentDialog>
	);
}
