"use client";

import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ClockIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef } from "react";

import { CurrencyText } from "@/components/core/currency-amount";
import { Highlight } from "@/components/site/highlight";
import { NewMark } from "@/components/site/new-mark";
import { scrollBehavior } from "@/lib/a11y";
import { scrollArea } from "@/lib/scroll-area";

import { startsAt, waitsForEvent } from "../hub-search";
import type { HubCategory, HubSet } from "../types";
import { artOf, CampaignArt, CampaignThumb } from "./campaign-art";
import {
	type CampaignGroup,
	campaignOf,
	endsSoon,
	isWaiting,
	laneOf,
	priceWords,
	SHOW_LABELS,
	type Show,
	type ShowChoice,
	segmentsOf,
	startWords,
	timeLeft,
	unlockPrice,
} from "./campaign-model";
import { SegmentBar } from "./segment-bar";

export interface ListProps {
	/** The arrows only move the focus, and Enter picks (in the drawer). */
	arrowsPick?: boolean;
	/** One list in the player's order, with no group names. */
	flat: boolean;
	groups: readonly CampaignGroup[];
	/** Campaigns that came since the player's last visit (#1559). */
	newIds: ReadonlySet<string>;
	nowMs: number;
	onSelect: (id: string) => void;
	selected: string | null;
	show: ShowChoice;
	/** Searched words to mark in the names. */
	words: readonly string[];
}

const ARROWS: Readonly<Record<string, number>> = {
	ArrowDown: 1,
	ArrowLeft: -1,
	ArrowRight: 1,
	ArrowUp: -1,
};

/** The arrows move the focus through the rows, and the selection with it. */
function arrowKeys({ arrowsPick = true, onSelect }: EntryProps) {
	return (event: KeyboardEvent<HTMLButtonElement>) => {
		const step = ARROWS[event.key];
		const list = event.currentTarget.closest("nav");
		if (!(step && list)) {
			return;
		}
		const rows = [...list.querySelectorAll<HTMLButtonElement>("[data-set]")];
		const next = rows[rows.indexOf(event.currentTarget) + step];
		if (!next) {
			return;
		}
		event.preventDefault();
		// The pick does the scrolling.
		next.focus({ preventScroll: arrowsPick });
		if (arrowsPick) {
			onSelect(next.dataset.set ?? "");
		}
	};
}

/** What a locked campaign waits for, in a few words. */
export function lockWords(set: HubSet, nowMs: number): string {
	const start = startsAt(set);
	if (start) {
		return startWords(start, nowMs);
	}
	if (waitsForEvent(set)) {
		return "Join the event server";
	}
	const price = unlockPrice(set);
	return price
		? priceWords(set, price, nowMs)
		: `After ${set.lockedBy.join(" and ")}`;
}

/** Says that a campaign is over, where every kind is shown (#1859). */
export function LaneMark({ lane }: { lane: Show }) {
	if (lane === "live") {
		return null;
	}
	const completed = lane === "completed";
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-1 text-xs",
				completed ? "text-success" : "text-muted-foreground"
			)}
		>
			{completed ? <CheckIcon aria-hidden="true" className="size-3" /> : null}
			{SHOW_LABELS[lane]}
		</span>
	);
}

/** What a row says under the name: what it waits for, else its time. */
function RowLine({
	category,
	mixed,
	set,
	show,
	nowMs,
}: {
	category: HubCategory;
	/** The list has every kind of campaign, so a row says which it is. */
	mixed: boolean;
	set: HubSet;
	show: Show;
	nowMs: number;
}) {
	const campaign = campaignOf(category, set, show);
	if (campaign.locked) {
		return (
			<span className="block truncate text-muted-foreground text-xs">
				<CurrencyText>{lockWords(set, nowMs)}</CurrencyText>
			</span>
		);
	}
	const total = campaign.steps.length;
	return (
		<span className="flex items-center gap-2">
			<SegmentBar
				className="flex-1"
				label={`${campaign.done} of ${total} steps done`}
				segments={segmentsOf(campaign)}
				thin
			/>
			{show === "live" && endsSoon(set.expiresAt, nowMs) && set.expiresAt ? (
				<span className="inline-flex shrink-0 items-center gap-1 text-destructive text-xs">
					<ClockIcon aria-hidden="true" className="size-3" />
					{timeLeft(set.expiresAt, nowMs)} left
				</span>
			) : null}
			{mixed ? <LaneMark lane={show} /> : null}
		</span>
	);
}

const count = (category: HubCategory, set: HubSet, show: Show) => {
	const c = campaignOf(category, set, show);
	return `${c.done}/${c.steps.length}`;
};

/** What the list knows about one campaign. */
interface EntryProps extends Omit<ListProps, "flat" | "groups"> {
	category: HubCategory;
	set: HubSet;
}

/** One campaign of the wide list: a 64 px row, higher when its name is long. */
function CampaignRow(entry: EntryProps) {
	const { category, newIds, nowMs, onSelect, selected, set, show, words } =
		entry;
	const active = set.id === selected;
	const lane = laneOf(set, show);
	const mixed = show === "all";
	const locked = lane === "live" && isWaiting(set);
	const faded = mixed && lane === "expired" && "opacity-60 grayscale";
	return (
		<li>
			<button
				aria-current={active ? "true" : undefined}
				className={cn(
					"relative flex min-h-16 w-full items-center gap-3 rounded-lg px-2 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
					active
						? "bg-tint-strong before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-brand"
						: "hover:bg-tint"
				)}
				data-set={set.id}
				onClick={() => onSelect(set.id)}
				onKeyDown={arrowKeys(entry)}
				type="button"
			>
				<CampaignThumb
					className={cn("size-12", faded)}
					locked={locked}
					src={artOf(category, set)}
				/>
				<span className="min-w-0 flex-1 space-y-1.5">
					<span className="flex items-baseline gap-2">
						<span
							className={cn(
								"wrap-anywhere min-w-0 flex-1 font-semibold text-sm",
								locked && "text-muted-foreground"
							)}
						>
							<Highlight text={set.name} words={words} />
						</span>
						{newIds.has(set.id) ? <NewMark className="self-center" /> : null}
						<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
							{count(category, set, lane)}
						</span>
					</span>
					<RowLine
						category={category}
						mixed={mixed}
						nowMs={nowMs}
						set={set}
						show={lane}
					/>
				</span>
			</button>
		</li>
	);
}

/**
 * The campaign list of tablets and computers, and of the phone's drawer: groups
 * of rows, or one plain list when the player chose an order (`flat`). Its own
 * box opens at the open row, and scrolls along with it.
 */
export function CampaignList({ flat, groups, ...entry }: ListProps) {
	const { selected } = entry;
	const list = useRef<HTMLElement>(null);
	const placed = useRef(false);
	useEffect(() => {
		const row = list.current?.querySelector<HTMLElement>(
			'[aria-current="true"]'
		);
		const box = row ? scrollArea(row) : null;
		if (!(selected && row && box?.hasAttribute("data-campaign-list"))) {
			return;
		}
		const behavior = placed.current ? scrollBehavior() : "instant";
		placed.current = true;
		const view = box.getBoundingClientRect();
		const { bottom, height, top } = row.getBoundingClientRect();
		if (top < view.top || bottom > view.bottom) {
			box.scrollTo({
				behavior,
				top: box.scrollTop + top - view.top - (view.height - height) / 2,
			});
		}
	}, [selected]);
	const rows = ({ category, sets }: CampaignGroup) =>
		sets.map((set) => (
			<CampaignRow {...entry} category={category} key={set.id} set={set} />
		));
	return (
		<nav aria-label="Campaigns" className="space-y-4" ref={list}>
			{flat ? (
				<ul className="space-y-0.5">{groups.flatMap(rows)}</ul>
			) : (
				groups.map((group) => (
					<section className="space-y-1" key={group.category.id}>
						<h2 className="px-2 font-display font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
							<Highlight text={group.category.name} words={entry.words} />
						</h2>
						<ul className="space-y-0.5">{rows(group)}</ul>
					</section>
				))
			)}
		</nav>
	);
}

/** One campaign of the phone strip: a 160 px card, all as high as the highest. */
function CampaignCard(entry: EntryProps) {
	const { category, newIds, nowMs, onSelect, selected, set, show, words } =
		entry;
	const active = set.id === selected;
	const lane = laneOf(set, show);
	const mixed = show === "all";
	const locked = lane === "live" && isWaiting(set);
	const faded = mixed && lane === "expired" && "opacity-60 grayscale";
	return (
		<li className="snap-start">
			<button
				aria-current={active ? "true" : undefined}
				className={cn(
					"relative flex h-full w-40 flex-col gap-1.5 rounded-lg p-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
					active
						? "bg-tint-strong before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-brand"
						: "bg-tint"
				)}
				data-set={set.id}
				onClick={() => onSelect(set.id)}
				onKeyDown={arrowKeys(entry)}
				type="button"
			>
				<span className="relative block">
					<CampaignArt
						className={cn("aspect-video w-full rounded-md", faded)}
						src={artOf(category, set)}
					/>
					{locked ? (
						<span className="absolute inset-0 flex items-center justify-center rounded-md bg-black/55 font-medium text-white text-xs">
							Locked
						</span>
					) : null}
				</span>
				<span className="flex items-baseline gap-2 px-0.5">
					<span className="wrap-anywhere min-w-0 flex-1 font-semibold text-sm">
						<Highlight text={set.name} words={words} />
					</span>
					{newIds.has(set.id) ? <NewMark className="self-center" /> : null}
					<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
						{count(category, set, lane)}
					</span>
				</span>
				<span className="mt-auto block px-0.5 pb-0.5">
					<RowLine
						category={category}
						mixed={mixed}
						nowMs={nowMs}
						set={set}
						show={lane}
					/>
				</span>
			</button>
		</li>
	);
}

/**
 * The campaign list of phones: a strip of cards that snaps as it scrolls
 * sideways, each group named at its start, or one plain row when the player
 * chose an order (`flat`). The open card scrolls into view.
 */
export function CampaignStrip({ flat, groups, ...entry }: ListProps) {
	const { selected } = entry;
	const strip = useRef<HTMLElement>(null);
	useEffect(() => {
		const box = strip.current;
		const card = box?.querySelector<HTMLElement>('[aria-current="true"]');
		if (!(selected && box && card)) {
			return;
		}
		const left = card.offsetLeft - box.offsetLeft - 16;
		const right = left + card.offsetWidth + 32;
		if (left < box.scrollLeft || right > box.scrollLeft + box.clientWidth) {
			box.scrollTo({ behavior: scrollBehavior(), left });
		}
	}, [selected]);
	const cards = ({ category, sets }: CampaignGroup) =>
		sets.map((set) => (
			<CampaignCard {...entry} category={category} key={set.id} set={set} />
		));
	return (
		<nav
			aria-label="Campaigns"
			className="page-bleed relative -mt-1 flex snap-x snap-mandatory scroll-px-[calc(1rem+var(--page-side,0rem))] gap-4 overflow-x-auto pt-1 pb-2"
			ref={strip}
		>
			{flat ? (
				<ul className="flex shrink-0 gap-2">{groups.flatMap(cards)}</ul>
			) : (
				groups.map((group) => (
					<section
						className="flex shrink-0 flex-col gap-1.5"
						key={group.category.id}
					>
						<h2 className="font-display font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
							{group.category.name}
						</h2>
						<ul className="flex gap-2">{cards(group)}</ul>
					</section>
				))
			)}
		</nav>
	);
}
