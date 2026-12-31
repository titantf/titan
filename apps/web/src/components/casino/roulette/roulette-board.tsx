"use client";

import {
	type RouletteStake,
	rouletteColour,
	rouletteSpot,
} from "@hype/contracts/roulette-rules";
import { type KeyboardEvent, useRef, useState } from "react";

import { TitanChip } from "../tables/titan-chip";
import {
	BOARD_BETWEEN,
	BOARD_COLUMNS,
	BOARD_FIELDS,
	BOARD_ROWS,
	type BoardPlace,
	placeAfterKey,
	spotLabel,
} from "./board";
import "./roulette.css";

const percent = (cells: number, of: number): string =>
	`${((cells / of) * 100).toFixed(3)}%`;

const fieldStyle = ({ h, w, x, y }: BoardPlace) => ({
	height: percent(h, BOARD_ROWS),
	left: percent(x - w / 2, BOARD_COLUMNS),
	top: percent(y - h / 2, BOARD_ROWS),
	width: percent(w, BOARD_COLUMNS),
});

const pointStyle = ({ x, y }: BoardPlace) => ({
	left: percent(x, BOARD_COLUMNS),
	top: percent(y, BOARD_ROWS),
});

/** The words on a field. */
function fieldText(id: string): string {
	const spot = rouletteSpot(id);
	if (spot?.kind === "straight") {
		return String(spot.numbers[0]);
	}
	return spot?.kind === "column" ? "2 to 1" : (spot?.label ?? "");
}

function fieldColour(id: string): string | undefined {
	const spot = rouletteSpot(id);
	if (spot?.kind === "straight") {
		return rouletteColour(spot.numbers[0] ?? 0);
	}
	return id === "red" || id === "black" ? id : undefined;
}

const coinsBySpot = (bets: readonly RouletteStake[]): Map<string, number> =>
	new Map(bets.map((bet) => [bet.spot, bet.coins]));

/**
 * The betting board. One tab stop: the arrow keys go from spot to spot, Enter
 * or Space puts the chosen chip on it. With `between` the bets on the lines
 * between numbers get a button of their own; without it only those with a chip
 * do, so a bet that was made is always in sight.
 */
export function RouletteBoard({
	between,
	locked,
	onBet,
	placed,
	waiting,
	won,
}: {
	between: boolean;
	locked: boolean;
	onBet: (spot: string) => void;
	/** Merged bets the server holds. */
	placed: readonly RouletteStake[];
	/** Merged bets that are not placed yet. */
	waiting: readonly RouletteStake[];
	/** The number the wheel stopped at last. */
	won: number | null;
}) {
	const [active, setActive] = useState("straight-0");
	const board = useRef<HTMLFieldSetElement>(null);
	const placedOn = coinsBySpot(placed);
	const waitingOn = coinsBySpot(waiting);
	const lines = between
		? BOARD_BETWEEN
		: BOARD_BETWEEN.filter(({ id }) => placedOn.has(id) || waitingOn.has(id));
	const places = [...BOARD_FIELDS, ...lines];
	const current = places.some(({ id }) => id === active)
		? active
		: "straight-0";

	const onKeyDown = (event: KeyboardEvent) => {
		const next = placeAfterKey(places, current, event.key);
		if (next === null) {
			return;
		}
		event.preventDefault();
		board.current
			?.querySelector<HTMLButtonElement>(`[data-spot="${next}"]`)
			?.focus();
	};

	const buttonProps = (id: string) => ({
		"aria-disabled": locked || undefined,
		"aria-label": spotLabel(id, placedOn.get(id) ?? 0, waitingOn.get(id) ?? 0),
		"data-spot": id,
		onClick: () => {
			if (!locked) {
				onBet(id);
			}
		},
		onFocus: () => setActive(id),
		onKeyDown,
		tabIndex: id === current ? 0 : -1,
	});
	const chipOn = (id: string) => {
		const extra = waitingOn.get(id) ?? 0;
		const coins = (placedOn.get(id) ?? 0) + extra;
		return coins > 0 ? (
			// A new amount is a new chip, so it lands again.
			<TitanChip
				className="roulette-chip"
				coins={coins}
				key={coins}
				lit={extra > 0}
			/>
		) : null;
	};

	return (
		<fieldset
			aria-label="Betting board"
			className="roulette-board"
			data-between={lines.length > 0 || undefined}
			ref={board}
		>
			{BOARD_FIELDS.map((place) => (
				<button
					{...buttonProps(place.id)}
					className="roulette-field"
					data-roulette={fieldColour(place.id)}
					data-straight={place.id.startsWith("straight") || undefined}
					data-won={place.id === `straight-${won}` || undefined}
					key={place.id}
					style={fieldStyle(place)}
					type="button"
				>
					{fieldText(place.id)}
					{chipOn(place.id)}
				</button>
			))}
			{lines.map((place) => (
				<button
					{...buttonProps(place.id)}
					className="roulette-between"
					key={place.id}
					style={pointStyle(place)}
					type="button"
				>
					{chipOn(place.id) ?? <span className="roulette-dot" />}
				</button>
			))}
		</fieldset>
	);
}
