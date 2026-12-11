"use client";

import { rewardUpTo } from "@hype/contracts/guilds-rules";
import { formatLeft } from "@hype/contracts/guilds-week";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";
import { formatNumber } from "@/lib/format";
import { guildVars } from "../parts";
import type { ContractOffer, ContractOption } from "../types";
import { contractSentence } from "../words";
import { METRIC_ICONS } from "./contract-card";
import { MedalBar } from "./medal-bar";
import { RewardChips } from "./reward-chips";

const RISK: Record<ContractOption["risk"], { label: string; tone: string }> = {
	hard: {
		label: "Hard · pays most",
		tone: "bg-destructive/15 text-destructive",
	},
	safe: { label: "Safe · pays least", tone: "bg-success/15 text-success" },
	standard: { label: "Standard", tone: "bg-tint-strong text-foreground" },
};

function OptionCard({
	checked,
	onChange,
	option,
}: {
	checked: boolean;
	onChange: () => void;
	option: ContractOption;
}) {
	const Icon = METRIC_ICONS[option.metric];
	return (
		<div
			className={cn(
				"relative flex flex-col gap-3 rounded-xl border bg-card p-3.5 has-focus-visible:ring-3 has-focus-visible:ring-ring",
				checked ? "border-foreground ring-1 ring-foreground" : "hover:bg-tint"
			)}
		>
			{/* The radio covers the card: one click or arrow key takes the choice. */}
			<input
				aria-label={`${option.title}, ${RISK[option.risk].label}: ${contractSentence(option)}`}
				checked={checked}
				className="absolute inset-0 z-10 cursor-pointer opacity-0"
				name="third-contract"
				onChange={onChange}
				type="radio"
				value={option.id}
			/>
			<span className="flex items-center justify-between gap-2">
				<span
					className={cn(
						"inline-flex h-5 items-center rounded px-1.5 font-semibold text-[11px] uppercase tracking-wide",
						RISK[option.risk].tone
					)}
				>
					{RISK[option.risk].label}
				</span>
				<span
					aria-hidden="true"
					className={cn(
						"flex size-4 items-center justify-center rounded-full border-2",
						checked ? "border-foreground" : "border-muted-foreground/50"
					)}
				>
					{checked ? (
						<span className="size-2 rounded-full bg-foreground" />
					) : null}
				</span>
			</span>
			<span className="flex items-start gap-2.5">
				<Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
				<span className="min-w-0">
					<span className="block font-display font-extrabold text-lg uppercase leading-none">
						{option.title}
					</span>
					<span className="mt-1 block text-muted-foreground text-xs">
						{contractSentence(option)}
					</span>
				</span>
			</span>
			<MedalBar
				goal={option.goal}
				marker={
					option.lastWeek === null
						? undefined
						: { label: "Last week", value: option.lastWeek }
				}
				progress={0}
				unit={option.unit}
			/>
			<span className="text-muted-foreground text-xs">
				{option.lastWeek === null
					? "Your guild has not played this yet."
					: `Last week your guild reached ${formatNumber(option.lastWeek)}.`}
			</span>
			<span className="mt-auto flex flex-col gap-1.5 border-t pt-3">
				<span className="text-muted-foreground text-xs">
					Gold pays in total
				</span>
				<RewardChips
					label="Gold pays in total"
					reward={rewardUpTo(option.rewards, "gold")}
				/>
			</span>
		</div>
	);
}

/**
 * The officers' choice of the week: one of three contracts becomes the
 * guild's third. Each card shows the goal as the same medal bar, with a
 * flag where the guild ended last week, so the trade is plain: a safe
 * medal for less, or a hard one for more.
 */
export function PickContractDialog({
	color,
	nowMs,
	offer,
	onOpenChange,
	onPick,
	open,
}: {
	/** The guild colour: the dialog is drawn outside the page's own tree. */
	color: string;
	nowMs: number;
	offer: ContractOffer;
	onOpenChange: (open: boolean) => void;
	onPick: (optionId: string) => void;
	open: boolean;
}) {
	const [picked, setPicked] = useState<string | null>(null);
	const option = offer.options.find((o) => o.id === picked);
	const left = new Date(offer.closesAt).getTime() - nowMs;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-4xl" style={guildVars(color)}>
				<DialogHeader>
					<DialogTitle className="font-display font-extrabold text-2xl uppercase">
						Pick the third contract
					</DialogTitle>
					<DialogDescription>
						One pick for the whole guild. It cannot be changed this week.
						{left > 0 ? ` ${formatLeft(left)} left to choose.` : ""}
					</DialogDescription>
				</DialogHeader>
				<div
					aria-label="Contract choices"
					className="grid gap-3 md:grid-cols-3"
					role="radiogroup"
				>
					{offer.options.map((o) => (
						<OptionCard
							checked={o.id === picked}
							key={o.id}
							onChange={() => setPicked(o.id)}
							option={o}
						/>
					))}
				</div>
				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Not now
					</Button>
					<Button
						disabled={!option}
						onClick={() => {
							if (option) {
								onPick(option.id);
								onOpenChange(false);
							}
						}}
					>
						{option ? `Take ${option.title}` : "Choose one"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
