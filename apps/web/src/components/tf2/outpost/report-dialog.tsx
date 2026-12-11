"use client";

// Report a trade or a comment to the moderators: one reason, and the
// reporter's own words if they have any.

import type { ReportInput } from "@hype/contracts/tf2-trading";
import {
	MAX_REPORT_DETAILS,
	REPORT_REASONS,
} from "@hype/contracts/tf2-trading";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { reportTrade, reportTradeComment } from "@/lib/tf2/trading";
import { toast } from "@/lib/toast";

import { Choice } from "../choice";
import { tradeError } from "./trade-errors";

type Reason = ReportInput["reason"];

const REASON_NAMES: Readonly<Record<Reason, string>> = {
	offensive: "Offensive",
	other: "Something else",
	"real-money": "Asks for real money",
	scam: "Scam",
	spam: "Spam",
	"wrong-item": "Wrong item shown",
};

export type ReportTarget =
	| { kind: "trade"; postId: string }
	| { commentId: string; kind: "comment"; postId: string };

export function ReportDialog({
	onOpenChange,
	open,
	target,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	target: ReportTarget;
}) {
	const [reason, setReason] = useState<Reason | null>(null);
	const [details, setDetails] = useState("");
	const send = useMutation({
		mutationFn: (input: ReportInput) =>
			target.kind === "trade"
				? reportTrade(target.postId, input)
				: reportTradeComment(target.postId, target.commentId, input),
		onError: (error) =>
			toast.error(tradeError(error, "Couldn't send the report.")),
		onSuccess: () => {
			toast.success("Reported. A moderator will look at it.");
			onOpenChange(false);
		},
	});
	const words = details.trim();
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>
						{target.kind === "trade"
							? "Report this trade"
							: "Report this comment"}
					</DialogTitle>
				</DialogHeader>
				<div className="flex flex-wrap gap-1.5">
					{REPORT_REASONS.map((id) => (
						<Choice
							className="h-9 px-3 font-medium text-sm"
							key={id}
							on={reason === id}
							onClick={() => setReason(id)}
						>
							{REASON_NAMES[id]}
						</Choice>
					))}
				</div>
				<Textarea
					aria-label="What happened"
					maxLength={MAX_REPORT_DETAILS}
					onChange={(event) => setDetails(event.target.value)}
					placeholder="What happened"
					rows={3}
					value={details}
				/>
				<DialogFooter>
					<Button
						disabled={reason === null || send.isPending}
						onClick={() =>
							reason &&
							send.mutate({ reason, ...(words ? { details: words } : {}) })
						}
					>
						Send report
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
