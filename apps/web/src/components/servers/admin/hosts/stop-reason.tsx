"use client";

import {
	POWER_REASON_MAX,
	POWER_REASON_MIN,
} from "@hype/contracts/staff-server-hosts";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";

import { ApiError } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

/** The API says somebody may play: the status on the page is too old. */
export const playersRefusal = (error: unknown) =>
	error instanceof ApiError && error.code === "PLAYERS_ONLINE";

export const reasonTooShort = (reason: string) =>
	reason.trim().length < POWER_REASON_MIN;

/**
 * The part of a question that takes the game down (a power action, a backup
 * put back): who would be dropped, and why it is done anyway. `needed` when
 * somebody plays or nobody can say so (`mayHavePlayers`).
 */
export function StopReason({
	id,
	needed,
	note = "Goes in the staff log with your name.",
	onChange,
	placeholder,
	players,
	value,
}: {
	id: string;
	needed: boolean;
	/** Who reads the reason. */
	note?: string;
	onChange: (reason: string) => void;
	placeholder: string;
	/** Null: unknown. */
	players: number | null;
	value: string;
}) {
	return (
		<>
			{needed ? (
				<p className="rounded-lg bg-warning/15 p-3 text-sm">
					{players === null
						? "The number of players is unknown. Anyone who plays now is dropped from the game."
						: `${countLabel(players, "player")} on the server now. They are dropped from the game.`}
				</p>
			) : null}
			<Field>
				<FieldLabel htmlFor={id}>
					{needed ? "Reason" : "Reason (optional)"}
				</FieldLabel>
				<Input
					autoComplete="off"
					id={id}
					maxLength={POWER_REASON_MAX}
					onChange={(e) => onChange(e.target.value)}
					placeholder={placeholder}
					value={value}
				/>
				<FieldDescription>{note}</FieldDescription>
			</Field>
		</>
	);
}
