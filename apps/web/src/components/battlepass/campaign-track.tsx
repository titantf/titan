"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import {
	type CSSProperties,
	type KeyboardEvent,
	useEffect,
	useRef,
} from "react";
import { brandCardStill } from "@/components/items/brand-cards/spec";
import { itemFrame } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import type { BattlepassLevel } from "@/components/progression/types";
import {
	isBigTier,
	type TierState,
	tierState,
	tierWords,
} from "./campaign-look";

/** How far a key moves the picked reward along the track, null for others. */
function keyStep(key: string, count: number): number | null {
	switch (key) {
		case "ArrowLeft":
			return -1;
		case "ArrowRight":
			return 1;
		case "Home":
			return -count;
		case "End":
			return count;
		default:
			return null;
	}
}

const reducedMotion = () =>
	typeof window !== "undefined" &&
	(window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.hasAttribute("data-quiet"));

/** The `data-pick` of a reward on the track: its tier and place in it. */
const pickId = (level: number, index: number) => `${level}:${index}`;

/**
 * Every tier of a campaign pass in a row that scrolls sideways (on a phone
 * too): a ticket stub per tier holding every reward of the tier, each in the
 * site's item frame (item-frame.css) with its name, and under it the rail,
 * lit up to the player's tier, with the tier's number punched through. A
 * tier is as wide as its rewards need; rare tiers get bigger tiles. Picking
 * a reward shows it in the showcase; the arrow keys step reward by reward,
 * the arrow buttons tier by tier. Styles: `.bpc-track` in
 * battlepass-campaign-track.css.
 */
export function CampaignTrack({
	levels,
	maxLevel,
	reached,
	selected,
	picked,
	onSelect,
	className,
}: {
	levels: readonly BattlepassLevel[];
	maxLevel: number;
	/** The player's tier, null when signed out. */
	reached: number | null;
	selected: number | null;
	/** Key of the reward shown in the showcase. */
	picked: string | null;
	onSelect: (level: number, key: string | null) => void;
	className?: string;
}) {
	const scroller = useRef<HTMLDivElement>(null);
	const shown = useRef(false);

	const picks = levels.flatMap((level) =>
		level.items.map((item, i) => ({
			id: pickId(level.level, i),
			key: item.key,
			level: level.level,
		}))
	);
	const at = Math.max(
		picks.findIndex((p) => p.level === selected && p.key === picked),
		picks.findIndex((p) => p.level === selected)
	);
	const current = picks[at] ?? null;

	// Keep the picked reward in view: centred on open, then nudged into view.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the pick moves; `current` is derived from it.
	useEffect(() => {
		const box = scroller.current;
		if (!box || selected === null) {
			return;
		}
		const el =
			(current &&
				box.querySelector<HTMLElement>(`[data-pick="${current.id}"]`)) ??
			box.querySelector<HTMLElement>(`[data-level="${selected}"]`);
		if (!el) {
			return;
		}
		// Measure against the scroller itself: offsetLeft counts from the page
		// shell, which sits further out.
		const boxRect = box.getBoundingClientRect();
		const elRect = el.getBoundingClientRect();
		const left =
			elRect.left -
			boxRect.left +
			box.scrollLeft +
			elRect.width / 2 -
			box.clientWidth / 2;
		const first = !shown.current;
		shown.current = true;
		const inView = elRect.left >= boxRect.left && elRect.right <= boxRect.right;
		if (first || !inView) {
			box.scrollTo({
				behavior: first || reducedMotion() ? "instant" : "smooth",
				left,
			});
		}
	}, [selected, picked]);

	const focusPick = (id: string) =>
		scroller.current
			?.querySelector<HTMLElement>(`[data-pick="${id}"]`)
			?.focus({ preventScroll: true });

	const tierIndex = levels.findIndex((l) => l.level === selected);
	const stepTier = (by: number) => {
		const next =
			levels[Math.min(levels.length - 1, Math.max(0, tierIndex + by))];
		if (next) {
			onSelect(next.level, null);
		}
	};
	const onKeyDown = (e: KeyboardEvent) => {
		const by = keyStep(e.key, picks.length);
		if (by === null) {
			return;
		}
		e.preventDefault();
		const next = picks[Math.min(picks.length - 1, Math.max(0, at + by))];
		if (next) {
			onSelect(next.level, next.key);
			focusPick(next.id);
		}
	};

	return (
		<div className={cn("bpc-track", className)}>
			<div className="bpc-track-head">
				<p className="bpc-track-title">
					Tiers {levels[0]?.level ?? 0} to {levels.at(-1)?.level ?? 0}
				</p>
				<div className="bpc-track-nav">
					<button
						aria-label="Previous tier"
						className="bpc-nav-btn"
						disabled={tierIndex <= 0}
						onClick={() => stepTier(-1)}
						type="button"
					>
						<ChevronLeftIcon aria-hidden="true" />
					</button>
					<button
						aria-label="Next tier"
						className="bpc-nav-btn"
						disabled={tierIndex >= levels.length - 1}
						onClick={() => stepTier(1)}
						type="button"
					>
						<ChevronRightIcon aria-hidden="true" />
					</button>
				</div>
			</div>
			<div className="bpc-scroll" ref={scroller}>
				<ol className="bpc-tiers">
					{levels.map((level) => (
						<TierStop
							big={isBigTier(level, maxLevel)}
							current={current?.level === level.level ? current.key : null}
							key={level.level}
							level={level}
							onKeyDown={onKeyDown}
							onSelect={onSelect}
							reached={reached}
							selected={level.level === selected}
						/>
					))}
				</ol>
			</div>
		</div>
	);
}

/** The stub picture for each state; signed out, every stub is plain paper. */
const STUB_STATE: Record<TierState, string | undefined> = {
	ahead: "upcoming",
	earned: "claimed",
	next: "upcoming",
	open: undefined,
};

/**
 * One tier on the track: its stub with a framed tile per reward (each a
 * button), over its stop on the rail.
 */
function TierStop({
	level,
	reached,
	big,
	selected,
	current,
	onSelect,
	onKeyDown,
}: {
	level: BattlepassLevel;
	reached: number | null;
	big: boolean;
	selected: boolean;
	/** Key of the picked reward when this is the picked tier. */
	current: string | null;
	onSelect: (level: number, key: string | null) => void;
	onKeyDown: (e: KeyboardEvent) => void;
}) {
	const state = tierState(level.level, reached);
	const here = reached !== null && level.level === reached;
	const n = level.items.length;
	return (
		<li
			aria-label={tierWords(level, state)}
			className="bpc-tier"
			data-big={big ? "" : undefined}
			data-current={here ? "" : undefined}
			data-level={level.level}
			data-lit={state === "earned" ? "" : undefined}
			data-selected={selected ? "" : undefined}
			data-state={state}
			style={{ "--bpc-n": Math.max(1, n) } as CSSProperties}
		>
			<span aria-hidden="true" className="bpc-here">
				{here ? "You are here" : null}
			</span>
			<div className="bpc-card">
				<div
					className="bp-stub bpc-stub"
					data-size={big ? "lg" : "md"}
					data-state={STUB_STATE[state]}
				>
					<ul className="bpc-items">
						{level.items.map((item, i) => (
							<li className="bpc-item" key={item.key}>
								<button
									aria-label={`Tier ${level.level}: ${item.quality} ${plainText(item.name)}`}
									aria-pressed={item.key === current}
									className="bpc-item-btn"
									data-pick={pickId(level.level, i)}
									onClick={() => onSelect(level.level, item.key)}
									onKeyDown={onKeyDown}
									tabIndex={item.key === current ? 0 : -1}
									title={plainText(item.name)}
									type="button"
								>
									<span
										className="bp-stub-art item-frame bpc-item-tile"
										{...itemFrame(item.quality)}
									>
										{/* biome-ignore lint/performance/noImgElement: item renders come from the item CDN at arbitrary sizes. */}
										<img
											alt=""
											className="bp-art-img"
											decoding="async"
											draggable={false}
											height={64}
											loading="lazy"
											src={brandCardStill(item.image, item.name) ?? item.image}
											width={64}
										/>
									</span>
									<span className="bp-stub-name">
										<ColouredText text={item.name} />
									</span>
								</button>
							</li>
						))}
					</ul>
					{state === "earned" ? (
						<span aria-hidden="true" className="bp-stub-tick">
							<CheckIcon strokeWidth={3.5} />
						</span>
					) : null}
				</div>
			</div>
			<span aria-hidden="true" className="bpc-rail">
				<span className="bpc-hole">{level.level}</span>
			</span>
		</li>
	);
}
