"use client";

// Actions on a contract page: the author's cancel (confirmed, nobody holding a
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
import { useState } from "react";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { CurrencyText } from "@/components/core/currency-amount";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { heldText } from "./format";

export function CancelJobButton({
	escrowCents,
	id,
	itemsHeld,
}: {
	escrowCents: number;
	id: string;
	/** Reward items of the author still held for this contract. */
	itemsHeld: number;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const cancel = useMutation({
		mutationFn: () =>
			api.post<{ refundedCents: number; returnedItems: number }>(
				`/api/player-contracts/${id}/cancel`
			),
		onError: (error) =>
			toast.error(
				error instanceof ApiError ? error.message : "Could not cancel"
			),
		// Also after a refusal: the contract is not what this page shows.
		onSettled: () => router.refresh(),
		onSuccess: (res) => {
			setOpen(false);
			toast.success(
				`Cancelled. ${heldText(res.refundedCents, res.returnedItems)} came back to you.`,
				{ icon: creditsToastIcon }
			);
		},
	});
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button variant="secondary" />}>
				Cancel contract
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Cancel this contract?</DialogTitle>
					<DialogDescription>
						It leaves the board at once and the unpaid{" "}
						<CurrencyText>{heldText(escrowCents, itemsHeld)}</CurrencyText>{" "}
						comes back to you. The listing fee is kept.
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<DialogClose render={<Button variant="ghost" />}>Keep it</DialogClose>
					<Button
						busy={cancel.isPending}
						onClick={() => cancel.mutate()}
						variant="destructive"
					>
						Cancel contract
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
