"use client";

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
import Link from "next/link";
import { useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { countLabel } from "@/lib/format";

import type { HubActions, HubContract } from "./types";

/** Same limit as the in-game `!rq <message>` report. */
export const REPORT_MAX = 256;

export const REPORT_REASONS = [
	{ id: "no-count", label: "Progress does not count" },
	{ id: "wrong-count", label: "It counts the wrong thing" },
	{ id: "impossible", label: "It cannot be done on our servers" },
	{ id: "too-hard", label: "Too hard for the reward" },
	{ id: "other", label: "Something else" },
] as const;

/**
 * Report a quest the player holds. Today this exists only in game
 * (`!rq <message>` on an active quest); the reports feed the "Reported
 * quests" list that staff work from.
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
	const [reason, setReason] = useState("");
	const [message, setMessage] = useState("");
	const submit = form.onSubmit(
		() => {
			onReport(contract.id, { message: message.trim(), reason });
			onOpenChange(false);
		},
		() => ({
			"report-message":
				reason === "other" && message.trim().length === 0
					? "Say what is wrong in a few words."
					: null,
			"report-reason": reason ? null : "Pick what is wrong.",
		})
	);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<form className="grid gap-4" noValidate onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>Report a problem with this quest</DialogTitle>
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
								{message.length}/{REPORT_MAX}
							</span>
						</div>
						<Textarea
							id="report-message"
							maxLength={REPORT_MAX}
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
						Staff read reports in the{" "}
						<Link
							className="font-medium text-brand-text underline-offset-4 hover:underline"
							href="/contracts?view=pool"
						>
							reported quests list
						</Link>
						. The quest stays yours and keeps its progress. In game you can swap
						a quest for another one once every 6 hours.
					</p>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button type="submit">Send report</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
