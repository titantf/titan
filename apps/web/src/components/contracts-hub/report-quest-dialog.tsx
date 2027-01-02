"use client";

import { QUEST_REPORT_MAX } from "@hype/contracts/contract-time";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Label } from "@hype/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import { Textarea } from "@hype/ui/components/textarea";
import { useState } from "react";

import { useDialogAnswer } from "@/hooks/use-dialog-answer";
import { useFormErrors } from "@/hooks/use-form-errors";
import { countLabel } from "@/lib/format";

import type { HubActions, HubContract } from "./types";

export const REPORT_REASONS = [
	{ id: "no-count", label: "Progress does not count" },
	{ id: "wrong-count", label: "It counts the wrong thing" },
	{ id: "impossible", label: "It cannot be done on our servers" },
	{ id: "too-hard", label: "Too hard for the reward" },
	{ id: "other", label: "Something else" },
] as const;

/**
 * The most a player can write: staff read "<reason>: <message>", and that has
 * the limit of the in-game `!rq <message>` report.
 */
export function reportMax(reason: string): number {
	const label = REPORT_REASONS.find((r) => r.id === reason)?.label;
	return QUEST_REPORT_MAX - (label ? `${label}: `.length : 0);
}

/**
 * Report a daily contract the player holds. In game this is `!rq <message>`
 * on an active daily contract; the reports feed the "Reported contracts"
 * list that staff work from. It closes when the report is in: a refused one
 * leaves the text for another try.
 */
export function ReportQuestDialog({
	contract,
	title,
	open,
	onOpenChange,
	onReport,
}: {
	contract: HubContract;
	/** The quest's objective, as written on its card. */
	title: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onReport: HubActions["onReport"];
}) {
	const form = useFormErrors();
	const { busy, forget, wait } = useDialogAnswer();
	const change = (next: boolean) => {
		if (!next) {
			forget();
		}
		onOpenChange(next);
	};
	const [reason, setReason] = useState("");
	const [message, setMessage] = useState("");
	const max = reportMax(reason);
	const wrong = () => {
		const text = message.trim();
		if (text.length > max) {
			return `Use at most ${max} characters.`;
		}
		return reason === "other" && text === ""
			? "Say what is wrong in a few words."
			: null;
	};
	const submit = form.onSubmit(
		() => {
			if (!busy) {
				wait(onReport(contract.id, { message: message.trim(), reason }), () =>
					change(false)
				);
			}
		},
		() => ({
			"report-message": wrong(),
			"report-reason": reason ? null : "Pick what is wrong.",
		})
	);
	return (
		<Dialog onOpenChange={change} open={open}>
			<DialogContent className="sm:max-w-md">
				<form className="grid gap-4" noValidate onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>Report a problem with this contract</DialogTitle>
						<DialogDescription>
							{title}.{" "}
							{contract.reports > 0
								? `${countLabel(contract.reports, "player has", "players have")} reported it.`
								: "Nobody has reported it yet."}
						</DialogDescription>
					</DialogHeader>
					<fieldset className="space-y-2">
						<legend className="pb-1 font-medium text-sm">What is wrong?</legend>
						<RadioGroup
							aria-label="What is wrong?"
							id="report-reason"
							onValueChange={(value) => {
								setReason(String(value));
								form.clear("report-reason");
								form.clear("report-message");
							}}
							value={reason}
							{...form.invalid("report-reason")}
						>
							{REPORT_REASONS.map((r) => (
								<Label
									className="flex items-center gap-2.5 font-normal"
									key={r.id}
								>
									<RadioGroupItem value={r.id} />
									{r.label}
								</Label>
							))}
						</RadioGroup>
						{form.error("report-reason")}
					</fieldset>
					<div className="space-y-1.5">
						<div className="flex items-baseline justify-between">
							<Label htmlFor="report-message">What happened (optional)</Label>
							<span className="text-muted-foreground text-xs tabular-nums">
								{message.length}/{max}
							</span>
						</div>
						<Textarea
							id="report-message"
							maxLength={max}
							onChange={(e) => {
								setMessage(e.target.value);
								form.clear("report-message");
							}}
							placeholder="Map, class and what you did when it should have counted."
							value={message}
							{...form.invalid("report-message")}
						/>
						{form.error("report-message")}
					</div>
					<p className="text-muted-foreground text-xs">
						Staff read every report in the admin portal. The contract stays
						yours and keeps its progress. In game you can swap a daily contract
						for another one once every 6 hours.
					</p>
					<DialogFooter>
						<Button
							onClick={() => change(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={busy} type="submit">
							Send report
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
