"use client";

import type { ClimbLook } from "@hype/contracts/climb";
import { shareText } from "@hype/contracts/climb-engine";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, RotateCcwIcon, Share2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { LookPicker } from "./look-picker";
import { SaveNote } from "./save-note";
import { titleShadow } from "./team-colors";
import type { Hud, Mode } from "./use-climb";
import type { SaveStatus } from "./use-climb-save";

/** The game always sits on its own painted sky, so its panels don't follow the site theme. */
function GameButton({
	busy = false,
	children,
	onClick,
	primary = false,
}: {
	/** Waiting on the server: the button says so and takes no second press. */
	busy?: boolean;
	children: ReactNode;
	onClick: () => void;
	primary?: boolean;
}) {
	return (
		<button
			aria-busy={busy || undefined}
			className={cn(
				"inline-flex h-11 items-center justify-center gap-2 rounded-xl px-3 font-semibold text-sm transition-transform hover:-translate-y-px focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-white/60 active:translate-y-px disabled:cursor-wait disabled:opacity-70 sm:px-4 sm:text-[15px]",
				primary
					? "bg-white text-[#141a2e] shadow-[0_4px_0_rgba(0,0,0,0.35)]"
					: "bg-black/35 text-white hover:bg-black/45"
			)}
			disabled={busy}
			onClick={onClick}
			type="button"
		>
			{children}
		</button>
	);
}

/** On a phone the bottom quarter is solid: the scene is slid up there
 * (climb-game.tsx), and its lower edge must not show. On a tablet the words
 * take two thirds of the frame and stand over the crates: darker there. */
const SCRIM =
	"absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-25% from-[#0b1020] via-60% via-transparent to-transparent p-4 text-white sm:justify-center sm:bg-gradient-to-r sm:from-0% sm:from-black/70 sm:via-50% sm:via-black/30 sm:max-xl:from-black/85 sm:max-xl:via-55% sm:max-xl:via-black/60 sm:p-5 xl:p-10";

const TITLE =
	"font-display font-extrabold text-[clamp(2.75rem,9vw,5.5rem)] uppercase leading-[0.88] sm:max-xl:text-6xl";

/**
 * The 3D stage's loading line inside a panel, on phones and tablets: there
 * the panel fills the game to its bottom edge, where wider screens show the
 * same line as a pill over the scene (climb-game.tsx, #5074).
 */
function StageNote({ text }: { text: string | null }) {
	if (!text) {
		return null;
	}
	return (
		<p
			className="font-semibold text-white/80 text-xs tabular-nums xl:hidden"
			role="status"
		>
			{text}
		</p>
	);
}

export function ReadyPanel({
	bestToday,
	blocked,
	day,
	loading,
	look,
	onLook,
	onStart,
	starting,
}: {
	bestToday: number;
	/** Why the 3D stage cannot run here, or null. A climb would be blind, so
	 * the reason stands where the start buttons would be. */
	blocked: string | null;
	day: number;
	/** What the 3D stage is still loading, or null once it is ready. */
	loading: string | null;
	look: ClimbLook;
	onLook: (change: Partial<ClimbLook>) => void;
	onStart: (mode: Mode) => void;
	/** The climb waiting on the server's tower. */
	starting: Mode | null;
}) {
	return (
		<div className={SCRIM}>
			{/* On a phone the rules stand at the top and the controls at the
			    bottom, with the climber between them. */}
			<div className="flex max-w-md flex-1 flex-col gap-3 sm:flex-none xl:gap-5">
				<div className="-mx-4 -mt-4 mb-auto space-y-1.5 bg-gradient-to-b from-black/75 via-65% via-black/60 to-transparent p-4 pb-10 sm:m-0 sm:space-y-3 sm:bg-none sm:p-0">
					<p className="font-semibold text-[11px] text-white/80 uppercase tracking-[0.25em]">
						Titan arcade, daily #{day}
					</p>
					{/* The page's own title stands right over the game on a phone. */}
					<h2
						className={cn(TITLE, "max-sm:sr-only")}
						style={{ textShadow: titleShadow(look.team) }}
					>
						The Climb
					</h2>
					<p className="text-sm text-white/85 sm:text-[15px] sm:leading-relaxed">
						<span className="hidden sm:inline">
							One tower, the same for everyone today.{" "}
						</span>
						Step to the side the next crate is on. Miss and you drop. Keep
						moving, the clock only refills when you climb.
					</p>
				</div>
				<LookPicker look={look} onPick={onLook} />
				{blocked ? (
					<p
						className="w-fit rounded-xl bg-black/45 px-3.5 py-2 font-semibold text-sm"
						role="status"
					>
						{blocked}
					</p>
				) : (
					<>
						<div className="flex gap-2 max-sm:[&>button]:grow">
							<GameButton
								busy={starting === "daily"}
								onClick={() => onStart("daily")}
								primary
							>
								Climb today's tower
							</GameButton>
							<GameButton
								busy={starting === "free"}
								onClick={() => onStart("free")}
							>
								{starting === "free" ? "Getting a tower" : "Free climb"}
							</GameButton>
						</div>
						<StageNote text={loading} />
						<p
							className={cn(
								"text-white/70 text-xs",
								loading && "hidden sm:block"
							)}
						>
							{bestToday > 0 ? `Your best today: floor ${bestToday}. ` : ""}
							<span className="sm:hidden">
								Tap the left or right half to step.
							</span>
							<span className="hidden sm:inline">
								Arrow keys or A and D, or tap the left or right half.
							</span>
						</p>
					</>
				)}
			</div>
		</div>
	);
}

export function OverPanel({
	best,
	day,
	hud,
	loading,
	look,
	mode,
	onLook,
	onStart,
	save,
	starting,
}: {
	best: { all: number; today: number };
	day: number;
	hud: Hud;
	/** What the 3D stage is still loading, or null once it is ready. */
	loading: string | null;
	look: ClimbLook;
	mode: Mode;
	/** Who climbs the next run: the class and team can change between runs. */
	onLook: (change: Partial<ClimbLook>) => void;
	onStart: (mode: Mode) => void;
	save: SaveStatus | null;
	starting: Mode | null;
}) {
	const [copied, setCopied] = useState(false);
	const record =
		mode === "daily"
			? hud.floor >= best.today && hud.floor > 0
			: hud.floor >= best.all && hud.floor > 0;
	// A free climb has one best; only the daily tower also has a best of the day.
	const numbers: [label: string, value: number][] =
		mode === "daily"
			? [
					["Coins", hud.coins],
					["Best today", best.today],
					["All time", best.all],
				]
			: [
					["Coins", hud.coins],
					["Best", best.all],
				];
	const share = () => {
		const text = shareText({
			coins: hud.coins,
			day: mode === "daily" ? day : null,
			floor: hud.floor,
		});
		navigator.clipboard?.writeText(text).then(
			() => {
				setCopied(true);
				setTimeout(() => setCopied(false), 1600);
			},
			() => undefined
		);
	};
	return (
		<div className={SCRIM}>
			{/* As on the start panel: on a phone the result stands at the top and
			    the controls at the bottom, with the climber between them. */}
			<div className="flex max-w-md flex-1 flex-col gap-3 sm:flex-none xl:gap-5">
				<div className="-mx-4 -mt-4 mb-auto space-y-3 bg-gradient-to-b from-black/75 via-65% via-black/60 to-transparent p-4 pb-8 sm:m-0 sm:space-y-3 sm:bg-none sm:p-0 xl:space-y-5">
					<div className="space-y-2">
						<p className="font-semibold text-[11px] text-white/80 uppercase tracking-[0.25em]">
							{hud.death === "time" ? "Out of time" : "Wrong way"}
							{record ? ", new best" : ""}
						</p>
						<h2
							className={TITLE}
							style={{ textShadow: titleShadow(look.team) }}
						>
							Floor {hud.floor}
						</h2>
					</div>
					<dl className="grid max-w-xs auto-cols-fr grid-flow-col gap-2 text-center">
						{numbers.map(([label, value]) => (
							<div className="rounded-xl bg-black/35 px-2 py-2.5" key={label}>
								<dt className="text-[11px] text-white/70">{label}</dt>
								<dd className="font-display font-extrabold text-xl tabular-nums">
									{value}
								</dd>
							</div>
						))}
					</dl>
				</div>
				<SaveNote floor={hud.floor} status={save} />
				<LookPicker look={look} onPick={onLook} />
				<div className="flex flex-wrap gap-2 max-sm:[&>button]:grow">
					<GameButton
						busy={starting === mode}
						onClick={() => onStart(mode)}
						primary
					>
						<RotateCcwIcon className="size-4" />
						Go again
					</GameButton>
					<GameButton onClick={share}>
						{copied ? (
							<CheckIcon className="size-4" />
						) : (
							<Share2Icon className="size-4" />
						)}
						{/* The icon alone on a phone, so the three fit in one row. */}
						<span className="max-sm:sr-only">
							{copied ? "Copied" : "Share"}
						</span>
					</GameButton>
					<GameButton
						busy={starting !== null && starting !== mode}
						onClick={() => onStart(mode === "daily" ? "free" : "daily")}
					>
						{mode === "daily" ? "Free climb" : "Today's tower"}
					</GameButton>
				</div>
				<StageNote text={loading} />
			</div>
		</div>
	);
}
