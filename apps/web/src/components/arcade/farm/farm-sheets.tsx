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

import { CreditsIcon } from "@/components/core/currency-icon";
import { formatCredits, formatNumber } from "@/lib/format";
import { PacketArt } from "./farm-art-items";
import { FarmArtDefs } from "./farm-art-parts";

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
				className="tf-sheet gap-0 overflow-hidden p-0 sm:max-w-xl"
				showCloseButton={false}
			>
				<FarmArtDefs />
				<DialogHeader className="tf-sheet-head gap-1.5 py-4 pr-14 pl-5">
					<DialogTitle className="font-display text-2xl leading-none font-extrabold uppercase">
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
						<span className="font-display flex items-center gap-1.5 text-lg font-extrabold tabular-nums">
							<CreditsIcon />
							{formatCredits(credits)}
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
				<p className="tf-sheet-note px-5 py-2.5 text-xs">{note}</p>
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
								<p className="font-display text-base leading-none font-extrabold uppercase">
									{item.name}
									{item.owned ? (
										<span className="tf-sheet-owned tabular-nums">
											{" "}
											x{formatNumber(item.owned)}
										</span>
									) : null}
								</p>
								<p className="tf-sheet-soft text-[13px] leading-snug">
									{item.blurb}
								</p>
								{item.facts?.length ? (
									<p className="tf-sheet-facts text-xs">
										{item.facts.join(". ")}.
									</p>
								) : null}
							</div>
							<div className="flex shrink-0 flex-col items-end gap-1.5">
								<span className="font-display flex items-center gap-1 text-base font-extrabold tabular-nums">
									<CreditsIcon className="size-3.5" />
									{formatCredits(item.price)}
								</span>
								<Button
									className="tf-sheet-button"
									disabled={credits === null || short || pendingId !== null}
									onClick={() => onBuy(item.id)}
									size="sm"
								>
									{pendingId === item.id ? "Buying" : "Buy seed"}
								</Button>
								{short ? (
									<span className="tf-sheet-accent text-[11px] font-medium">
										Not enough credits
									</span>
								) : null}
							</div>
						</li>
					);
				})}
			</ul>
		</FarmSheet>
	);
}
