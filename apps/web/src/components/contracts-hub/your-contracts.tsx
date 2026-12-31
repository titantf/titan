"use client";

import { Dialog, DialogContent, DialogTitle } from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";
import { useState } from "react";

import { CurrencyText } from "@/components/core/currency-amount";

import {
	ContractCard,
	contractTitle,
	MainAction,
	PinButton,
} from "./contract-card";
import { placesTaken, yourContracts } from "./contract-places";
import { ContractStepper } from "./contract-stepper";
import { displayState } from "./hub-model";
import { clockLine } from "./hub-sections";
import { KindTab, kindVars } from "./kind-meta";
import type { ContractsHub, HubActions, HubContract } from "./types";

interface Props {
	actions: HubActions;
	hub: ContractsHub;
	nowMs: number;
}

/** One held contract, small. Its name opens the whole card in a window. */
function YourContract({
	actions,
	contract,
	hub,
	nowMs,
}: Props & { contract: HubContract }) {
	const [open, setOpen] = useState(false);
	const state = displayState(contract, nowMs);
	const title = contractTitle(contract);
	return (
		<article
			aria-label={title}
			className={cn(
				"flex h-full flex-col gap-2 rounded-2xl border-(--kind) border-l-4 bg-card pt-1 pr-2 pb-3 pl-3",
				state === "ready" && "ring-2 ring-success/60",
				state === "late" && "ring-2 ring-destructive/50"
			)}
			style={kindVars(contract.kind)}
		>
			<div className="flex items-center justify-between gap-2">
				<KindTab className="rounded-md" contract={contract} />
				<PinButton contract={contract} onPin={actions.onPin} title={title} />
			</div>
			<h3>
				<button
					className="line-clamp-2 text-left font-display font-extrabold text-lg uppercase leading-tight underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() => setOpen(true)}
					type="button"
				>
					{title}
				</button>
			</h3>
			<div className="mt-auto pr-1">
				<ContractStepper contract={contract} />
			</div>
			<p
				className={cn(
					"text-muted-foreground text-xs tabular-nums",
					state === "late" && "text-destructive",
					state === "ready" && "text-success"
				)}
			>
				<CurrencyText>{clockLine(contract, nowMs)}</CurrencyText>
			</p>
			<div className="pr-1">
				<MainAction
					actions={actions}
					contract={contract}
					full={null}
					nowMs={nowMs}
					pending={actions.pending.includes(contract.id)}
					state={state}
					title={title}
					viewer={hub.viewer}
				/>
			</div>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent>
					<DialogTitle className="sr-only">{title}</DialogTitle>
					<ContractCard
						actions={actions}
						contract={contract}
						nowMs={nowMs}
						viewer={hub.viewer}
					/>
				</DialogContent>
			</Dialog>
		</article>
	);
}

/**
 * "Your contracts" over the tabs (#1858): everything the player took, from the
 * Market, Side Hustle, Elite and their guild, wherever they look. One row that
 * swipes when it is wider than the page. With nothing taken there is nothing.
 */
export function YourContracts({ actions, hub, nowMs }: Props) {
	const held = yourContracts(hub.contracts, nowMs);
	if (!hub.viewer || held.length === 0) {
		return null;
	}
	const { max, plusMax } = hub.places;
	return (
		<section aria-labelledby="your-contracts" className="space-y-2">
			<div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 sm:gap-x-3">
				<h2
					className="font-display font-extrabold text-lg uppercase leading-none sm:text-xl"
					id="your-contracts"
				>
					Your contracts
				</h2>
				<p className="text-muted-foreground text-sm tabular-nums">
					{placesTaken(hub.contracts)} of {max}
					<span className="sr-only"> places taken</span>
				</p>
				{max < plusMax ? (
					<Link
						className="ml-auto text-muted-foreground text-xs underline underline-offset-2 sm:text-sm"
						href="/plus"
					>
						{plusMax} with Titan+
					</Link>
				) : null}
			</div>
			<ul className="page-bleed relative flex snap-x snap-mandatory scroll-px-[calc(1rem+var(--page-side,0rem))] gap-3 overflow-x-auto py-1 md:mx-0 md:scroll-px-0 md:px-0.5">
				{held.map((contract) => (
					<li
						className="w-[70%] max-w-72 shrink-0 snap-start sm:w-52 lg:min-w-48 lg:flex-1"
						key={contract.id}
					>
						<YourContract
							actions={actions}
							contract={contract}
							hub={hub}
							nowMs={nowMs}
						/>
					</li>
				))}
			</ul>
		</section>
	);
}
