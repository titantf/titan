import Link from "next/link";

import { profileHref } from "@/components/core/user-chip";
import { LevelChip } from "@/components/progression/level-badge";
import { isTfClass } from "@/lib/class-avatar";
import { formatNumber } from "@/lib/format";

import { ClassIcon, PlayerFace, PlusBadge } from "./player-faces";
import type { LivePlayer } from "./types";
import { flagEmoji, titleCase } from "./utils";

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
					<Link
						className="truncate font-medium text-sm hover:underline"
						href={profileHref(player.steamId)}
						prefetch={false}
					>
						<span aria-hidden="true">{flagEmoji(player.country)} </span>
						{player.name}
					</Link>
					{player.plus ? <PlusBadge /> : null}
				</span>
				<span className="block text-muted-foreground text-xs">
					{known ? titleCase(tfClass) : "Picking a class"},{" "}
					{formatNumber(player.sessionMinutes)} min on
				</span>
			</span>
			<LevelChip level={player.level} />
		</li>
	);
}

/**
 * Who is playing on a server: RED and BLU side by side in the team colours,
 * each player with their class, picture, level and Titan+ mark, then the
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
