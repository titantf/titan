"use client";

import {
	type LockerMatchBoard as Board,
	type LockerKind,
	type LockerMatchMove,
	PAIRS,
} from "@hype/contracts/daily-games/locker-match";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { itemImageUrl } from "@/lib/items";

import { LockerDoor } from "../art/locker-door";
import { boardKey, firstClick } from "./press";

const COLUMNS = 4;

/** What a locker can hold: real item art of the site. */
const KINDS: Record<LockerKind, { image: string; name: string }> = {
	bottle: { image: "images/items/bottle.png", name: "Bottle" },
	gift: { image: "images/items/gift.png", name: "Gift" },
	key: { image: "images/items/key.png", name: "Key" },
	sandvich: { image: "images/items/sandvich.png", name: "Sandvich" },
};

const nameAt = (board: Board, index: number): string => {
	const kind = board.lockers[index];
	return kind ? KINDS[kind].name : "";
};

export function lockerMatchStatus(board: Board): string {
	if (board.pairs >= PAIRS) {
		return "All 4 pairs found.";
	}
	if (board.triesLeft <= 0) {
		return `Out of tries. You found ${board.pairs} of ${PAIRS} pairs.`;
	}
	if (board.open !== null) {
		return `Locker ${board.open + 1} holds a ${nameAt(board, board.open)}. Open the locker with the other one.`;
	}
	if (board.miss) {
		const [a, b] = board.miss;
		return `No match: ${nameAt(board, a)} and ${nameAt(board, b)}. Both stay open until your next pick.`;
	}
	return board.pairs > 0
		? "A pair. It stays open."
		: "Open a locker, then find the locker with the same thing in it.";
}

function Locker({
	board,
	index,
	locked,
	onOpen,
}: {
	board: Board;
	index: number;
	locked: boolean;
	onOpen: (locker: number) => void;
}) {
	const kind = board.lockers[index] ?? null;
	const matched = board.matched[index] ?? false;
	const missed = board.miss?.includes(index) ?? false;
	const first = board.open === index;
	const open = kind !== null;
	let spoken = "closed";
	if (kind) {
		spoken = `${KINDS[kind].name}, ${matched ? "pair found" : "open"}`;
	}
	return (
		<button
			aria-disabled={locked || matched || first}
			aria-label={`Locker ${index + 1}: ${spoken}`}
			className={cn(
				"relative aspect-[3/4] overflow-hidden rounded-lg bg-[#e9dfc8] outline-none [perspective:500px] focus-visible:ring-3 focus-visible:ring-ring",
				matched && "ring-2 ring-success",
				first && "ring-2 ring-brand-text",
				missed && "ring-2 ring-destructive"
			)}
			data-autofocus={index === 0 ? "" : undefined}
			data-locker={index}
			onClick={firstClick(() => onOpen(index))}
			type="button"
		>
			<span className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 p-1.5">
				{kind ? (
					<>
						{/* biome-ignore lint/performance/noImgElement: static legacy item art served from /assets */}
						<img
							alt=""
							className="min-h-0 w-full flex-1 object-contain"
							height={96}
							src={itemImageUrl(KINDS[kind].image)}
							width={96}
						/>
						<span className="font-semibold text-[#2a2f36] text-[11px] leading-tight sm:text-xs">
							{KINDS[kind].name}
						</span>
					</>
				) : null}
			</span>
			<span
				className="absolute inset-0 origin-left transition-transform duration-300 ease-out [backface-visibility:hidden] motion-reduce:transition-none"
				style={{ transform: open ? "rotateY(-100deg)" : "none" }}
			>
				<LockerDoor number={index + 1} team={index < COLUMNS ? "red" : "blu"} />
			</span>
			{matched ? (
				<span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-success text-background">
					<CheckIcon aria-hidden="true" className="size-3.5" />
				</span>
			) : null}
		</button>
	);
}

/**
 * Eight lockers in two rows. Arrow keys move between lockers, Enter or Space
 * opens one, and the keys 1 to 8 open a locker directly.
 */
export function LockerMatchBoard({
	board,
	locked,
	onMove,
}: {
	board: Board;
	locked: boolean;
	onMove: (move: LockerMatchMove) => void;
}) {
	const over = board.pairs >= PAIRS || board.triesLeft <= 0;
	const open = (locker: number) => {
		const free = !board.matched[locker] && board.open !== locker;
		if (!(locked || over) && free) {
			onMove({ locker });
		}
	};
	const onKeyDown = (event: React.KeyboardEvent<HTMLFieldSetElement>) => {
		const key = boardKey(event);
		if (key === null) {
			return;
		}
		// A key that is held down opens one locker, not the next one too.
		if (key === "Enter" && event.repeat) {
			event.preventDefault();
			return;
		}
		const number = Number.parseInt(key, 10);
		if (number >= 1 && number <= board.lockers.length) {
			if (!event.repeat) {
				open(number - 1);
			}
			return;
		}
		const step = {
			ArrowDown: COLUMNS,
			ArrowLeft: -1,
			ArrowRight: 1,
			ArrowUp: -COLUMNS,
		}[key];
		const from = Number(
			(event.target as HTMLElement).closest<HTMLElement>("[data-locker]")
				?.dataset.locker
		);
		if (step === undefined || Number.isNaN(from)) {
			return;
		}
		const to = from + step;
		if (to >= 0 && to < board.lockers.length) {
			event.preventDefault();
			event.currentTarget
				.querySelector<HTMLElement>(`[data-locker="${to}"]`)
				?.focus();
		}
	};
	return (
		<div className="mx-auto max-w-lg space-y-4">
			<dl className="flex justify-center gap-8 text-center">
				<div>
					<dt className="text-muted-foreground text-xs">Pairs found</dt>
					<dd className="font-display font-extrabold text-2xl tabular-nums leading-none">
						{board.pairs} of {PAIRS}
					</dd>
				</div>
				<div>
					<dt className="text-muted-foreground text-xs">Tries left</dt>
					<dd className="font-display font-extrabold text-2xl tabular-nums leading-none">
						{board.triesLeft}
					</dd>
				</div>
			</dl>
			{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: arrow and number keys are shortcuts for the buttons inside */}
			<fieldset
				className="grid min-w-0 grid-cols-4 gap-2 sm:gap-3"
				onKeyDown={onKeyDown}
			>
				<legend className="sr-only">Lockers</legend>
				{/* The four pictures are fetched up front, so an open locker never shows up empty. */}
				<span aria-hidden="true" className="hidden">
					{Object.values(KINDS).map((kind) => (
						// biome-ignore lint/performance/noImgElement: static legacy item art served from /assets
						<img
							alt=""
							height={96}
							key={kind.name}
							src={itemImageUrl(kind.image)}
							width={96}
						/>
					))}
				</span>
				{board.lockers.map((_, index) => (
					<Locker
						board={board}
						index={index}
						// biome-ignore lint/suspicious/noArrayIndexKey: eight fixed lockers, the position is the identity
						key={index}
						locked={locked || over}
						onOpen={open}
					/>
				))}
			</fieldset>
		</div>
	);
}
