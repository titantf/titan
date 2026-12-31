import { GUILD_RUN_POINTS } from "@hype/contracts/guild-picks-rules";
import {
	CAP_SHARE,
	COUNTED_MEMBERS,
	GUILD_BASE_SEATS,
	MINIMUM_SHARE,
} from "@hype/contracts/guilds-rules";
import type { ReactNode } from "react";
import { MedalBar } from "../hq/medal-bar";
import { WeekStrip } from "../hq/week-strip";
import type { GuildFlag } from "../types";
import { CountedFigures } from "./figures";
import {
	LeaveDrawing,
	LooksDrawing,
	RivalDrawing,
	WaitDrawing,
} from "./small-drawings";

const percent = (share: number): string => `${Math.round(share * 100)}%`;

/**
 * A member's share from nothing to the cap, with the notch at the minimum
 * when the contract pays rewards.
 */
function ShareDrawing({ notch = true }: { notch?: boolean }) {
	return (
		<div aria-hidden="true" className="w-full max-w-44">
			<div className="relative mb-1 h-4 text-[10px] text-muted-foreground leading-4">
				{notch ? (
					<span className="absolute left-[10%] -translate-x-1/2 font-semibold text-foreground">
						{percent(MINIMUM_SHARE)}
					</span>
				) : null}
				<span className="absolute right-0 font-semibold text-foreground">
					{percent(CAP_SHARE)}
				</span>
			</div>
			<div className="relative h-2.5 rounded-l-[3px] bg-tint-strong">
				<div className="h-full w-[38%] rounded-l-[3px] bg-success" />
				{notch ? (
					<span className="absolute -inset-y-1 left-[10%] w-0.5 bg-foreground/70" />
				) : null}
				<span className="absolute -inset-y-0.5 right-0 w-0.5 bg-foreground/70" />
			</div>
		</div>
	);
}

function Tile({ children, line }: { children: ReactNode; line: string }) {
	return (
		<li className="flex flex-col items-center gap-3 rounded-xl bg-tint px-3 py-4 text-center">
			<div className="flex h-16 w-full items-center justify-center">
				{children}
			</div>
			<p className="text-balance text-muted-foreground text-xs leading-snug">
				{line}
			</p>
		</li>
	);
}

/** The heading and the grid both sets of tiles stand in. */
function Rules({ children }: { children: ReactNode }) {
	return (
		<section aria-labelledby="rules-title" id="rules">
			<h2
				className="mb-4 font-display font-extrabold text-2xl uppercase leading-none"
				id="rules-title"
			>
				How the week works
			</h2>
			<ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</ul>
		</section>
	);
}

function ResetTile({ nowMs }: { nowMs: number }) {
	return (
		<Tile line="Everything resets on Monday, 00:00 UTC.">
			<WeekStrip className="w-full max-w-44" nowMs={nowMs} />
		</Tile>
	);
}

function MedalTile() {
	return (
		<Tile line="Bronze at half the goal, silver at the goal, gold at one and a half.">
			<MedalBar
				className="w-full max-w-44"
				goal={100}
				progress={72}
				unit="percent"
			/>
		</Tile>
	);
}

/** The rules that hold for picked contracts today: four of the eight. */
export function ContractRuleTiles({ nowMs }: { nowMs: number }) {
	return (
		<Rules>
			<ResetTile nowMs={nowMs} />
			<MedalTile />
			<Tile
				line={`A finished run adds ${GUILD_RUN_POINTS} points. One member adds ${percent(CAP_SHARE)} of the goal at most.`}
			>
				<ShareDrawing notch={false} />
			</Tile>
			<Tile line="A contract finished in your first 24 hours does not count.">
				<WaitDrawing />
			</Tile>
		</Rules>
	);
}

/**
 * How the guild week works, as eight small drawings with one line each.
 * No paragraph of rules anywhere: every rule here is also drawn where it
 * applies (the medal bar, your share, the best-15 line, the week strip).
 */
export function RuleTiles({
	flag,
	nowMs,
	rival,
}: {
	flag: GuildFlag;
	nowMs: number;
	rival: GuildFlag | null;
}) {
	return (
		<Rules>
			<ResetTile nowMs={nowMs} />
			<MedalTile />
			<Tile
				line={`Only your best ${COUNTED_MEMBERS} members make the guild score.`}
			>
				<CountedFigures
					counted={COUNTED_MEMBERS}
					showText={false}
					total={GUILD_BASE_SEATS}
				/>
			</Tile>
			<Tile
				line={`Add ${percent(MINIMUM_SHARE)} of a goal to earn its rewards. One member adds ${percent(CAP_SHARE)} at most.`}
			>
				<ShareDrawing />
			</Tile>
			<Tile line="A new member's points count after 24 hours.">
				<WaitDrawing />
			</Tile>
			<Tile line="Leave, and the points you earned stay with the guild.">
				<LeaveDrawing flag={flag} />
			</Tile>
			<Tile line="Rivals are matched on score and active members.">
				<RivalDrawing flag={flag} rival={rival} />
			</Tile>
			<Tile line="Levels unlock looks and battle pass XP. Never power, credits or items.">
				<LooksDrawing flag={flag} />
			</Tile>
		</Rules>
	);
}
