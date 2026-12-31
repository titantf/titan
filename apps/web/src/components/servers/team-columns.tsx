import { ClassIcon } from "@/components/core/class-icon";
import { Flag } from "@/components/core/flag";
import { Num } from "@/components/core/num";
import { AwayMark } from "@/components/core/presence-dot";
import { PlayerRole } from "@/components/player/player-level";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { PlayerLink } from "@/components/social/profile-hover";
import { isTfClass } from "@/lib/class-avatar";
import { PlayerFace } from "./player-faces";
import type { LivePlayer } from "./types";
import { titleCase } from "./utils";
import "@/servers-list.css";

const TEAMS = [
	{ key: "red", label: "RED" },
	{ key: "blu", label: "BLU" },
] as const;

function PlayerLine({ player }: { player: LivePlayer }) {
	const { className: tfClass } = player;
	const known = isTfClass(tfClass);
	return (
		<li className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-tint">
			<span
				aria-hidden="true"
				className="team-class-mark"
				data-team={player.team}
			>
				{isTfClass(tfClass) ? (
					<ClassIcon className="size-full" tfClass={tfClass} />
				) : null}
			</span>
			<PlayerFace player={player} />
			<span className="min-w-0 flex-1">
				<span className="flex items-center gap-1.5">
					<PlayerLink
						className="truncate font-medium text-sm hover:underline"
						steamId={player.steamId}
					>
						<Flag className="mr-1.5" code={player.country} />
						{player.name}
					</PlayerLink>
					<PlayerRole marks steamId={player.steamId} />
					{player.away ? <AwayMark /> : null}
				</span>
				<span className="block text-muted-foreground text-xs">
					{known ? titleCase(tfClass) : "Picking a class"},{" "}
					<Num value={player.sessionMinutes} /> min on
				</span>
			</span>
			<CareerLevelChip level={player.level} rebirths={player.rebirths} />
		</li>
	);
}

/**
 * Who is playing on a server: RED and BLU side by side in the team colours,
 * each player with their class, picture, level and role symbol, then the
 * spectators. Only players with a Titan account are listed.
 */
export function TeamColumns({ players }: { players: readonly LivePlayer[] }) {
	const spectators = players.filter((p) => p.team === "spectator");
	return (
		<div className="space-y-4">
			<div className="grid gap-3 md:grid-cols-2">
				{TEAMS.map((team) => {
					const on = players.filter((p) => p.team === team.key);
					return (
						<section
							aria-labelledby={`team-${team.key}`}
							className="team-column"
							data-team={team.key}
							key={team.key}
						>
							<h3
								className="flex items-baseline justify-between px-2 font-display font-extrabold text-xl uppercase"
								id={`team-${team.key}`}
							>
								{team.label}
								<span className="font-sans font-semibold text-sm tabular-nums opacity-80">
									{on.length}
								</span>
							</h3>
							{on.length > 0 ? (
								<ul className="mt-1 space-y-0.5">
									{on.map((p) => (
										<PlayerLine key={p.steamId} player={p} />
									))}
								</ul>
							) : (
								<p className="px-2 py-3 text-sm opacity-80">
									Nobody with a Titan account on {team.label} right now.
								</p>
							)}
						</section>
					);
				})}
			</div>
			{spectators.length > 0 ? (
				<section aria-labelledby="team-spectators" className="space-y-1">
					<h3
						className="px-2 font-semibold text-muted-foreground text-sm"
						id="team-spectators"
					>
						Spectating ({spectators.length})
					</h3>
					<ul className="grid gap-0.5 md:grid-cols-2">
						{spectators.map((p) => (
							<PlayerLine key={p.steamId} player={p} />
						))}
					</ul>
				</section>
			) : null}
		</div>
	);
}
