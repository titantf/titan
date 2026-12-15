"use client";

import type { AdventDoor, AdventRewardView } from "@hype/contracts/advent";
import { cn } from "@hype/ui/lib/utils";
import { AwardIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { PlusCrest } from "@/components/commerce/plus-crest";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { ItemImg, itemFrame } from "@/components/items/item-image";

import { utcDayLabel } from "../shared/season";
import { rewardHelp, rewardListText, rewardText } from "./copy";

const SIZES = { lg: "size-20", md: "size-14", sm: "size-11" } as const;

/** The quality colour a part is drawn in; Titan Plus is always Unique. */
function qualityOf(part: AdventRewardView): string {
	if (part.kind === "item" || part.kind === "flair") {
		return part.quality;
	}
	return part.kind === "plus" ? "Unique" : "Common";
}

/** One reward part in the site's quality frame. */
export function RewardArt({
	part,
	size = "md",
	className,
}: {
	part: AdventRewardView;
	size?: keyof typeof SIZES;
	className?: string;
}) {
	const quality = qualityOf(part);
	let art: ReactNode;
	if (part.kind === "item") {
		art = (
			<ItemImg
				alt=""
				image={part.image}
				preview={{
					count: part.quantity > 1 ? part.quantity : null,
					description: part.description,
					image: part.image,
					itemId: part.itemId,
					name: part.name,
					quality: part.quality,
				}}
				quality={part.quality}
			/>
		);
	} else if (part.kind === "flair") {
		art = <AwardIcon aria-hidden="true" className="size-1/2" />;
	} else if (part.kind === "plus") {
		art = <PlusCrest className="size-3/4" size={40} tier="gold" />;
	} else {
		art = <CurrencyIcon className="size-3/5 scale-100" currency={part.kind} />;
	}
	return (
		<span
			className={cn(
				"item-frame flex shrink-0 items-center justify-center overflow-hidden bg-tint p-1.5",
				SIZES[size],
				className
			)}
			{...itemFrame(quality)}
		>
			{art}
		</span>
	);
}

/** Art, name and what it does, one row per part. */
export function RewardList({
	parts,
	size = "md",
}: {
	parts: readonly AdventRewardView[];
	size?: keyof typeof SIZES;
}) {
	return (
		<ul className="space-y-3">
			{parts.map((part) => (
				<li className="flex items-center gap-3" key={rewardText(part)}>
					<RewardArt part={part} size={size} />
					<span className="min-w-0">
						<span className="block font-semibold text-[15px] leading-tight">
							{rewardText(part)}
						</span>
						<span className="mt-0.5 block text-muted-foreground text-sm leading-snug">
							{rewardHelp(part)}
						</span>
					</span>
				</li>
			))}
		</ul>
	);
}

/**
 * "What you have collected": one tile per opened door, in door order. The
 * tile of `landed` drops in (the reward that just left the scene) and is
 * scrolled into view inside the strip.
 */
export function CollectedStrip({
	doors,
	landed,
	selected,
	onPick,
}: {
	doors: readonly AdventDoor[];
	landed: number | null;
	selected: number | null;
	onPick: (day: number) => void;
}) {
	const strip = useRef<HTMLUListElement>(null);
	useEffect(() => {
		if (landed === null) {
			return;
		}
		const list = strip.current;
		const tile = list?.querySelector<HTMLElement>(`[data-day="${landed}"]`);
		if (list && tile) {
			list.scrollLeft =
				tile.offsetLeft - list.clientWidth / 2 + tile.offsetWidth / 2;
		}
	}, [landed]);
	const opened = doors.filter((d) => d.state === "opened" && d.reward);
	if (opened.length === 0) {
		return (
			<p className="rounded-2xl bg-tint px-4 py-5 text-muted-foreground text-sm">
				Nothing yet. What you get from each door is kept here.
			</p>
		);
	}
	return (
		<ul
			className="flex gap-2 overflow-x-auto rounded-2xl bg-tint p-3"
			ref={strip}
		>
			{opened.map((door) => {
				const parts = door.reward ?? [];
				const [first] = parts;
				return (
					<li className="shrink-0" data-day={door.day} key={door.day}>
						<button
							aria-current={selected === door.day ? "true" : undefined}
							aria-label={`Door ${door.day}, ${utcDayLabel(door.date)}: ${rewardListText(parts)}`}
							className={cn(
								"flex w-24 flex-col items-center gap-1.5 rounded-xl px-2 pt-2 pb-2.5 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring",
								selected === door.day && "bg-tint-strong",
								landed === door.day && "adv-landed"
							)}
							onClick={() => onPick(door.day)}
							type="button"
						>
							<span className="relative">
								{first ? <RewardArt part={first} size="md" /> : null}
								{parts.length > 1 ? (
									<span className="absolute -right-2 -bottom-1 rounded-full bg-background px-1.5 font-bold text-[11px] tabular-nums">
										+{parts.length - 1}
									</span>
								) : null}
							</span>
							<span className="font-display font-extrabold text-sm uppercase tabular-nums leading-none">
								Door {door.day}
							</span>
							<span className="line-clamp-2 text-center text-muted-foreground text-xs leading-tight">
								{first ? rewardText(first) : ""}
							</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}
