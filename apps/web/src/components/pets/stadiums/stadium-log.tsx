// The battles of a stadium and everyone who held it (#3613).
import type {
	StadiumFight,
	StadiumReign,
} from "@hype/contracts/pets/stadiums-api";
import { RelativeTime } from "@/components/site/relative-time";
import { PlayerCell } from "@/components/stats/player-cell";
import { durationLabel } from "@/components/supply/format";

import { HolderName } from "./stadium-holder";
import { fightLine } from "./stadium-words";

/** Who beat whom, round by round. */
export function Rounds({ rounds }: Pick<StadiumFight, "rounds">) {
	return (
		<ol className="space-y-1 border-border border-l-2 pl-3 text-muted-foreground text-sm">
			{rounds.map(({ challenger, defender, healthLeft, won }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the rounds of a battle never change
				<li key={at}>
					{won
						? `${challenger} beat ${defender}`
						: `${defender} beat ${challenger}`}
					, {healthLeft} health left
				</li>
			))}
		</ol>
	);
}

export function Battles({ battles }: { battles: readonly StadiumFight[] }) {
	return (
		<section className="space-y-3 rounded-3xl bg-card p-3 sm:p-6">
			<h2 className="font-semibold text-xl">Last battles</h2>
			{battles.length > 0 ? (
				<ul className="space-y-4">
					{battles.map((fight) => (
						<li className="space-y-1.5" key={fight.at}>
							{fight.challenger ? (
								<PlayerCell player={fight.challenger} />
							) : null}
							<p className="text-sm">
								{fightLine(fight)},{" "}
								<RelativeTime
									className="text-muted-foreground"
									date={fight.at}
									past
								/>
							</p>
							<Rounds rounds={fight.rounds} />
						</li>
					))}
				</ul>
			) : (
				<p className="text-muted-foreground text-sm">
					Nobody has fought here yet.
				</p>
			)}
		</section>
	);
}

const heldFor = ({ from, to }: StadiumReign, now: string): string =>
	durationLabel(Date.parse(to ?? now) - Date.parse(from));

export function History({
	history,
	now,
}: {
	history: readonly StadiumReign[];
	now: string;
}) {
	return (
		<section className="space-y-3 rounded-3xl bg-card p-3 sm:p-6">
			<h2 className="font-semibold text-xl">Who held it</h2>
			{history.length > 0 ? (
				<ul className="space-y-3 text-sm">
					{history.map((reign) => (
						<li
							className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
							key={reign.from}
						>
							<HolderName guildName={reign.guildName} holder={reign.holder} />
							<span className="text-muted-foreground tabular-nums">
								{heldFor(reign, now)}
								{reign.to ? "" : ", still holds it"}
							</span>
						</li>
					))}
				</ul>
			) : (
				<p className="text-muted-foreground text-sm">Nobody has held it yet.</p>
			)}
		</section>
	);
}
