"use client";

/**
 * The farm's menus (Seed Shop here; friends and the daily check-in in
 * farm-sheets-social.tsx), drawn like the HUD: dark stained wood, cream
 * print, the barn's red on the header. Presentational only: each one shows
 * the rows it is given and reports what was pressed. No rule and no number
 * lives here; prices, counts and notes come in as props.
 */

import "./farm-land.css";
import "./farm-sheets.css";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
	GetCurrencyButton,
	MissingNote,
} from "@/components/commerce/swap/get-currency-button";
import { CurrencyText } from "@/components/core/currency-amount";
import { Credits, Num } from "@/components/core/num";
import { PacketArt } from "./farm-art-items";
import { FarmArtDefs } from "./farm-art-parts";

/** The menu to open again after getting credits for it (#2057). */
export interface FarmChoices {
	panel: "land" | "shop";
}
export const FARM_PLACE = "farm";
export const farmKeep = (panel: FarmChoices["panel"]) => ({
	choices: { panel } satisfies FarmChoices,
	place: FARM_PLACE,
});

export interface FarmSheetProps {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}

/** The menu every sheet is printed on: a red header, dark wood, one close button. */
export function FarmSheet({
	open,
	onOpenChange,
	title,
	lead,
	children,
	footer,
}: FarmSheetProps & {
	title: string;
	lead: string;
	children: ReactNode;
	footer?: ReactNode;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent
				className="tf-sheet flex flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
				showCloseButton={false}
			>
				<FarmArtDefs />
				<DialogHeader className="tf-sheet-head gap-1.5 py-4 pr-14 pl-5">
					<DialogTitle className="font-display font-extrabold text-2xl uppercase leading-none">
						{title}
					</DialogTitle>
					<DialogDescription className="text-[13px] text-inherit opacity-90">
						{lead}
					</DialogDescription>
				</DialogHeader>
				<DialogClose
					render={
						<Button
							className="absolute top-3 right-3 text-[#fbeecb] hover:bg-white/15 hover:text-[#fbeecb]"
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<XIcon />
					<span className="sr-only">Close</span>
				</DialogClose>
				<div className="max-h-[min(68dvh,34rem)] overflow-y-auto overscroll-contain">
					{children}
				</div>
				{footer ? (
					<div className="tf-sheet-foot flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]">
						{footer}
					</div>
				) : null}
			</DialogContent>
		</Dialog>
	);
}

/** A seed packet of crop `cropId`, as drawn in the seed bag. */
export function SeedPacket({
	cropId,
	className,
}: {
	cropId: string;
	className?: string;
}) {
	return (
		<span className={cn("tf-sheet-slot", className)}>
			<PacketArt className="size-full" id={cropId} />
		</span>
	);
}

export interface FarmShopRow {
	blurb: string;
	/** Short facts, for example "60 drips to grow". */
	facts?: readonly string[];
	id: string;
	name: string;
	/** Seeds of this crop the player holds now. */
	owned?: number;
	/** Price of one seed in credit cents. */
	price: number;
}

/** The Seed Shop: one shelf per crop, bought with credits. */
export function FarmShopSheet({
	open,
	onOpenChange,
	items,
	credits,
	creditsLabel = "Your credits",
	note,
	pendingId = null,
	onBuy,
}: FarmSheetProps & {
	items: readonly FarmShopRow[];
	/** A line above the shelves, for example the weekly pay cap. */
	note?: string;
	/** The player's credits in cents, or null when not known (signed out). */
	credits: number | null;
	creditsLabel?: string;
	pendingId?: string | null;
	onBuy: (id: string) => void;
}) {
	return (
		<FarmSheet
			footer={
				credits === null ? (
					<span className="tf-sheet-soft">Sign in to buy seeds.</span>
				) : (
					<>
						<span className="tf-sheet-soft">{creditsLabel}</span>
						<span className="flex items-center gap-1.5 font-display font-extrabold text-lg tabular-nums">
							<Credits cents={credits} />
						</span>
					</>
				)
			}
			lead="Each seed costs its price in credits and goes into your seed bag."
			onOpenChange={onOpenChange}
			open={open}
			title="Seed Shop"
		>
			{note ? (
				<p className="tf-sheet-note px-5 py-2.5 text-xs">
					<CurrencyText>{note}</CurrencyText>
				</p>
			) : null}
			<ul>
				{items.map((item) => {
					const short = credits !== null && credits < item.price;
					return (
						<li
							className="tf-sheet-shelf flex items-center gap-3 px-4 py-3"
							key={item.id}
						>
							<SeedPacket
								className="w-16 shrink-0 sm:w-[4.5rem]"
								cropId={item.id}
							/>
							<div className="min-w-0 flex-1 space-y-1">
								<p className="font-display font-extrabold text-base uppercase leading-none">
									{item.name}
									{item.owned ? (
										<span className="tf-sheet-owned tabular-nums">
											{" "}
											x<Num value={item.owned} />
										</span>
									) : null}
								</p>
								<p className="tf-sheet-soft text-[13px] leading-snug">
									{item.blurb}
								</p>
								{item.facts?.length ? (
									<p className="tf-sheet-facts text-xs">
										<CurrencyText>{`${item.facts.join(". ")}.`}</CurrencyText>
									</p>
								) : null}
							</div>
							<div className="flex shrink-0 flex-col items-end gap-1.5">
								<span className="flex items-center gap-1 font-display font-extrabold text-base tabular-nums">
									<Credits cents={item.price} />
								</span>
								{short ? (
									<GetCurrencyButton
										amount={item.price - credits}
										className="tf-sheet-button"
										currency="credits"
										keep={farmKeep("shop")}
										size="sm"
									/>
								) : (
									<Button
										busy={pendingId !== null}
										className="tf-sheet-button"
										disabled={credits === null}
										onClick={() => onBuy(item.id)}
										size="sm"
									>
										{pendingId === item.id ? "Buying" : "Buy seed"}
									</Button>
								)}
								{short ? (
									<MissingNote
										amount={item.price - credits}
										className="tf-sheet-accent font-medium text-[11px]"
										currency="credits"
									/>
								) : null}
							</div>
						</li>
					);
				})}
			</ul>
		</FarmSheet>
	);
}
