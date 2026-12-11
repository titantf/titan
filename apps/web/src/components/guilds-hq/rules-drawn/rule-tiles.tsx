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

/** A member's share from nothing to the cap, with the notch at the minimum. */
function ShareDrawing() {
	return (
		<div aria-hidden="true" className="w-full max-w-44">
			<div className="text-muted-foreground relative mb-1 h-4 text-[10px] leading-4">
				<span className="text-foreground absolute left-[10%] -translate-x-1/2 font-semibold">
					{percent(MINIMUM_SHARE)}
				</span>
				<span className="text-foreground absolute right-0 font-semibold">
					{percent(CAP_SHARE)}
				</span>
			</div>
			<div className="border-foreground/70 bg-tint-strong relative h-2.5 rounded-l-[3px] border-r-2">
				<div className="bg-success h-full w-[38%] rounded-l-[3px]" />
				<span className="bg-foreground/70 absolute -inset-y-1 left-[10%] w-0.5" />
			</div>
		</div>
	);
}

function Tile({ children, line }: { children: ReactNode; line: string }) {
	return (
		<li className="bg-tint flex flex-col items-center gap-3 rounded-xl px-3 py-4 text-center">
			<div className="flex h-16 w-full items-center justify-center">
				{children}
			</div>
			<p className="text-muted-foreground text-xs leading-snug text-balance">
				{line}
			</p>
		</li>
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
		<section aria-labelledby="rules-title" id="rules">
			<h2
				className="font-display mb-4 text-2xl leading-none font-extrabold uppercase"
				id="rules-title"
			>
				How the week works
			</h2>
			<ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
				<Tile line="Everything resets on Monday, 00:00 UTC.">
					<WeekStrip className="w-full max-w-44" nowMs={nowMs} />
				</Tile>
				<Tile line="Bronze at half the goal, silver at the goal, gold at one and a half.">
					<MedalBar
						className="w-full max-w-44"
						goal={100}
						progress={72}
						unit="percent"
					/>
				</Tile>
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
				<Tile line="Levels unlock looks. Never power, credits or items.">
					<LooksDrawing flag={flag} />
				</Tile>
			</ul>
		</section>
	);
}
