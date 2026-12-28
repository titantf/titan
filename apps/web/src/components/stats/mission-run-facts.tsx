import type { MissionRunDetail } from "@hype/contracts/mission-runs";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { serverHref } from "@/components/servers/utils";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel, formatNumber } from "@/lib/format";

import { modeLabel, timeLabel } from "./mission-runs";
import { Stars } from "./mission-team";
import { missionTime, teamLabel } from "./mission-times";

function Fact({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="min-w-0 px-4 py-3">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="break-words font-semibold tabular-nums">{children}</dd>
		</div>
	);
}

function ServerName({
	server,
}: {
	server: NonNullable<MissionRunDetail["server"]>;
}) {
	return server.id ? (
		<Link
			className="underline underline-offset-2"
			href={serverHref({ serverId: server.id }) as Route}
		>
			{server.name}
		</Link>
	) : (
		server.name
	);
}

/** The run in short. What was not saved with it has no field. */
export function RunFacts({ run }: { run: MissionRunDetail }) {
	const { creditGrade, lostTries, rank, seconds, server, stars, tries, waves } =
		run;
	const facts: [label: string, value: ReactNode][] = [];
	if (seconds !== null) {
		facts.push([timeLabel(run), missionTime(seconds, run.exact)]);
	}
	if (rank !== undefined) {
		facts.push(["Rank", `#${formatNumber(rank)}`]);
	}
	facts.push([
		"Finished",
		<RelativeTime date={run.completedAt} key="finished" withTitle />,
	]);
	if (server) {
		facts.push(["Server", <ServerName key="server" server={server} />]);
	}
	facts.push(["Mode", modeLabel(run.mode)], ["Team", teamLabel(run.teamSize)]);
	if (waves !== undefined) {
		facts.push(["Waves", countLabel(waves, "wave")]);
	}
	if (tries.length > 0) {
		facts.push(["Lost tries", lostTries]);
	}
	if (stars !== undefined) {
		facts.push(["Stars", <Stars key="stars" stars={stars} />]);
	}
	if (creditGrade !== undefined) {
		facts.push(["Credits", creditGrade]);
	}
	return (
		<dl
			className={cn(
				"grid grid-cols-2 rounded-xl bg-card",
				// Never one of them alone in the last row.
				facts.length % 4 === 1 ? "sm:grid-cols-3" : "sm:grid-cols-4"
			)}
		>
			{facts.map(([label, value]) => (
				<Fact key={label} label={label}>
					{value}
				</Fact>
			))}
		</dl>
	);
}
