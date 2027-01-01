"use client";

import type {
	PayloadPushBoard as Board,
	PayloadPushMove,
} from "@hype/contracts/daily-games/payload-push";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";

import { Cart } from "../art/cart";
import { boardKey, firstClick } from "./press";

const CREAM = "bg-[#efe3c6] text-[#27475b]";

export function payloadPushStatus(board: Board): string {
	const last = board.signs.at(-1) ?? 0;
	const before = board.signs.at(-2);
	if (before === undefined) {
		return `The first sign says ${last}. Will the next one be higher or lower?`;
	}
	if (board.stopped) {
		const called = last < before ? "higher" : "lower";
		const made =
			board.position === 1 ? "1 checkpoint" : `${board.position} checkpoints`;
		return `The next sign was ${last}, not ${called}. The cart stops after ${made}.`;
	}
	if (board.position >= board.checkpoints) {
		return `The last sign was ${last}. End of the line: the cart made all ${board.checkpoints} checkpoints.`;
	}
	const how = last === before ? "the same, which counts" : "a right call";
	return `The next sign was ${last}: ${how}. Checkpoint ${board.position} of ${board.checkpoints}.`;
}

function Sign({ board, index }: { board: Board; index: number }) {
	const value = board.signs[index];
	const miss = board.stopped && index === board.position + 1;
	const reached = value !== undefined && !miss;
	return (
		<li
			className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-1"
			style={{ left: `${(index / board.checkpoints) * 100}%` }}
		>
			<span
				className={cn(
					"flex size-9 items-center justify-center rounded-full font-display font-extrabold text-lg tabular-nums leading-none ring-2 sm:size-11 sm:text-xl",
					reached && `${CREAM} ring-[#5885a2]`,
					miss && "bg-destructive/15 text-destructive ring-destructive",
					value === undefined && "bg-muted text-muted-foreground ring-border"
				)}
			>
				{value ?? "?"}
			</span>
			<span className="whitespace-nowrap text-[11px] text-muted-foreground">
				{index === 0 ? "Start" : null}
				{index === board.checkpoints ? "End" : null}
				{miss ? <span className="text-destructive">Stopped</span> : null}
			</span>
			<span className="sr-only">
				{index === 0 ? "Start sign" : `Checkpoint ${index} sign`}:{" "}
				{value ?? "not reached"}
			</span>
		</li>
	);
}

/**
 * The track with its six signs and the cart on it, and the call: higher or
 * lower. Up and Down arrows work while the focus is on the board.
 */
export function PayloadPushBoard({
	board,
	locked,
	onMove,
}: {
	board: Board;
	locked: boolean;
	onMove: (move: PayloadPushMove) => void;
}) {
	const over = board.stopped || board.position >= board.checkpoints;
	const current = board.signs[board.position] ?? 0;
	const progress = (board.position / board.checkpoints) * 100;
	const call = (guess: PayloadPushMove["guess"]) => {
		if (!(locked || over)) {
			onMove({ guess });
		}
	};
	return (
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: arrow keys are a shortcut for the two buttons inside
		<fieldset
			className="mx-auto min-w-0 max-w-2xl space-y-6"
			onKeyDown={(event) => {
				const key = boardKey(event);
				const arrow = key === "ArrowUp" || key === "ArrowDown";
				// A key that is held down makes one call, not one per sign.
				if (arrow || (key === "Enter" && event.repeat)) {
					event.preventDefault();
				}
				if (arrow && !event.repeat) {
					call(key === "ArrowUp" ? "higher" : "lower");
				}
			}}
		>
			<legend className="sr-only">The track and your call</legend>
			<div className="px-[9%]">
				<div aria-hidden="true" className="relative h-16 sm:h-20">
					<span
						className="absolute bottom-0 w-16 -translate-x-1/2 transition-[left] duration-700 ease-out motion-reduce:transition-none sm:w-20"
						style={{ left: `${progress}%` }}
					>
						<Cart lit={!board.stopped} />
					</span>
				</div>
				<div className="relative h-1.5 rounded-full bg-muted">
					<span
						className="block h-full rounded-full bg-[#5885a2] transition-[width] duration-700 ease-out motion-reduce:transition-none"
						style={{ width: `${progress}%` }}
					/>
				</div>
				<ol className="relative mt-3 h-16">
					{Array.from({ length: board.checkpoints + 1 }, (_, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed signs along the track
						<Sign board={board} index={index} key={index} />
					))}
				</ol>
			</div>
			{over ? null : (
				<div className="flex flex-col items-center gap-3">
					<p className="text-muted-foreground text-sm">
						{board.position === 0
							? "The start sign says"
							: `The sign at checkpoint ${board.position} says`}
					</p>
					<p
						className={cn(
							"flex size-24 items-center justify-center rounded-2xl font-display font-extrabold text-6xl tabular-nums leading-none ring-4 ring-[#5885a2]",
							CREAM
						)}
					>
						{current}
					</p>
					<p className="font-semibold text-sm">The next sign will be</p>
					<div className="grid w-full max-w-sm grid-cols-2 gap-3">
						<Button
							className="h-12 text-base"
							data-autofocus=""
							disabled={locked}
							onClick={firstClick(() => call("lower"))}
							variant="secondary"
						>
							<ArrowDownIcon aria-hidden="true" />
							Lower
						</Button>
						<Button
							className="h-12 text-base"
							disabled={locked}
							onClick={firstClick(() => call("higher"))}
							variant="secondary"
						>
							<ArrowUpIcon aria-hidden="true" />
							Higher
						</Button>
					</div>
					<p className="hidden text-muted-foreground text-xs md:block">
						Keyboard: Up arrow for higher, Down arrow for lower.
					</p>
				</div>
			)}
		</fieldset>
	);
}
