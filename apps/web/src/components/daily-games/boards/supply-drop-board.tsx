"use client";

import { tierFor } from "@hype/contracts/daily-games/rewards";
import {
	type SupplyDropBoard as Board,
	HAULS,
	type Haul,
	type SupplyDropMove,
} from "@hype/contracts/daily-games/supply-drop";
import { cn } from "@hype/ui/lib/utils";

import { Crate } from "../art/crate";
import { boardKey } from "./press";

const haulLabel = (haul: Haul) =>
	tierFor("supply-drop", HAULS.indexOf(haul)).label;

export function supplyDropStatus(board: Board): string {
	const haul = board.picked === null ? null : board.crates[board.picked];
	if (!haul || board.picked === null) {
		return "Pick a crate. All three open once you have picked.";
	}
	return `You picked crate ${board.picked + 1}: ${haulLabel(haul).toLowerCase()}.`;
}

/** Three crates in a row. Press one, or use the keys 1, 2 and 3. */
export function SupplyDropBoard({
	board,
	locked,
	onMove,
}: {
	board: Board;
	/** No input right now: waiting for the server, or the play is over. */
	locked: boolean;
	onMove: (move: SupplyDropMove) => void;
}) {
	const pick = (crate: number) => {
		if (!locked && board.picked === null) {
			onMove({ crate });
		}
	};
	return (
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: number keys are a shortcut for the buttons inside
		<fieldset
			className="mx-auto grid min-w-0 max-w-xl grid-cols-3 gap-2 pt-3 sm:gap-5"
			onKeyDown={(event) => {
				const crate = ["1", "2", "3"].indexOf(boardKey(event) ?? "");
				if (crate >= 0) {
					pick(crate);
				}
			}}
		>
			<legend className="sr-only">Crates</legend>
			{board.crates.map((haul, index) => {
				const picked = board.picked === index;
				return (
					<button
						aria-disabled={locked || board.picked !== null}
						aria-label={
							haul
								? `Crate ${index + 1}: ${haulLabel(haul)}${picked ? ", your pick" : ""}`
								: `Pick crate ${index + 1}`
						}
						className={cn(
							"group flex flex-col items-center gap-1 rounded-2xl px-1 pt-3 pb-2 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring sm:px-4",
							board.picked === null && !locked && "hover:bg-tint",
							picked && "bg-tint ring-2 ring-brand",
							board.picked !== null && !picked && "opacity-70"
						)}
						data-autofocus={index === 0 ? "" : undefined}
						// biome-ignore lint/suspicious/noArrayIndexKey: three fixed crates, the position is the identity
						key={index}
						onClick={() => pick(index)}
						type="button"
					>
						<span className="block aspect-square w-full max-w-36">
							<Crate haul={haul} number={index + 1} />
						</span>
						<span className="min-h-10 text-center text-sm leading-tight">
							<span className="block font-semibold">
								{haul ? haulLabel(haul) : `Crate ${index + 1}`}
							</span>
							{picked ? (
								<span className="block font-semibold text-brand-text text-xs">
									Your pick
								</span>
							) : null}
						</span>
					</button>
				);
			})}
		</fieldset>
	);
}
