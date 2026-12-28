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
import { CheckIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import { GetCurrencyButton } from "@/components/commerce/swap/get-currency-button";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";
import { useKeptChoices } from "@/hooks/use-kept-choices";

import { dropWords } from "./hub-words";
import type { HubActions, HubContract } from "./types";

/* The report form is a chunk of its own, loaded when its button is pointed at. */
const loadReportDialog = () => import("./report-quest-dialog");
const preloadReportDialog = preloadChunk(loadReportDialog);
const ReportQuestDialog = dynamic(
	() => loadReportDialog().then((m) => m.ReportQuestDialog),
	{ ssr: false }
);

/** Give a contract up: the dialog says what it costs before it happens. */
export function DropAction({
	contract,
	title,
	credits,
	late,
	onDrop,
}: {
	contract: HubContract;
	title: string;
	credits: number;
	/** The time limit is over. */
	late: boolean;
	onDrop: HubActions["onDrop"];
}) {
	const [open, setOpen] = useState(false);
	const words = dropWords(contract, credits, late);
	// Back from getting credits: the window opens again (#2057).
	const place = `drop:${contract.id}`;
	useKeptChoices(place, true, () => setOpen(true));
	return (
		<>
			<Button
				className="w-full border-destructive text-destructive"
				onClick={() => setOpen(true)}
				variant="outline"
			>
				Giving up?
			</Button>
			{words.canPay ? (
				<ConfirmDialog
					confirmLabel="Drop contract"
					description={words.description}
					destructive
					hold
					onConfirm={() => onDrop(contract.id)}
					onOpenChange={setOpen}
					open={open}
					title={`Drop ${title}?`}
				/>
			) : (
				<Dialog onOpenChange={setOpen} open={open}>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>Not enough credits to drop {title}</DialogTitle>
							<DialogDescription>
								Dropping costs{" "}
								<CurrencyAmount
									amount={contract.dropFeeCents ?? 0}
									currency="credits"
								/>{" "}
								and you have{" "}
								<CurrencyAmount amount={credits} currency="credits" />.{" "}
								{words.instead}
							</DialogDescription>
						</DialogHeader>
						<DialogFooter>
							<Button onClick={() => setOpen(false)} variant="outline">
								Close
							</Button>
							<GetCurrencyButton
								amount={(contract.dropFeeCents ?? 0) - credits}
								currency="credits"
								keep={{ choices: {}, place }}
							/>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			)}
		</>
	);
}

/** Says that a running daily contract looks broken. */
export function ReportAction({
	contract,
	title,
	onReport,
}: {
	contract: HubContract;
	title: string;
	onReport: HubActions["onReport"];
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	if (contract.reportedByMe) {
		return (
			<span className="inline-flex h-7 items-center gap-1 px-2.5 text-muted-foreground text-xs">
				<CheckIcon aria-hidden="true" className="size-3.5" /> You reported this
			</span>
		);
	}
	return (
		<>
			<Button
				className="text-muted-foreground"
				onClick={() => setOpen(true)}
				onFocus={preloadReportDialog}
				onPointerEnter={preloadReportDialog}
				size="sm"
				variant="ghost"
			>
				Report a problem
			</Button>
			{mounted ? (
				<ReportQuestDialog
					contract={contract}
					onOpenChange={setOpen}
					onReport={onReport}
					open={open}
					title={title}
				/>
			) : null}
		</>
	);
}
