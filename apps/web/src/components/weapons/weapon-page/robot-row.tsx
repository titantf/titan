import type { WeaponRobot } from "@hype/contracts/weapons/dex";
import { Badge } from "@hype/ui/components/badge";
import Link from "next/link";

import { ClassIcon } from "@/components/core/class-icon";
import { MapPicture } from "@/components/servers/map-picture";
import { mapHref } from "@/components/servers/rotation-model";
import { missionPath } from "@/components/stats/mission-path";
import { StatLines } from "@/components/tf2/stat-lines";

import { chanceText, noDropText, wavesText } from "./weapon-words";

const LINK = "underline underline-offset-2 hover:text-foreground";

/** The map, a link when it has a page. */
function MapName({ name, title }: WeaponRobot["map"]) {
	return name ? (
		<Link className={LINK} href={mapHref(name)} prefetch={false}>
			{title}
		</Link>
	) : (
		<span>{title}</span>
	);
}

/** One robot of one mission: who it is, where, and whether it drops it. */
export function RobotRow({ robot }: { robot: WeaponRobot }) {
	const { chancePct, cls, giant, map, mission, name, stats, title, waves } =
		robot;
	const never = noDropText(robot);
	return (
		<li className="flex min-w-0 gap-3 rounded-lg bg-tint p-3 text-sm">
			<MapPicture
				className="h-[45px] w-20 shrink-0 rounded"
				height={45}
				map={map.name ?? map.id}
				px={80}
				width={80}
			/>
			<div className="min-w-0 flex-1 space-y-1">
				<p className="flex flex-wrap items-center gap-1.5">
					<ClassIcon named tfClass={cls} />
					<span className="wrap-anywhere min-w-0 font-semibold">{name}</span>
					{giant ? <Badge variant="outline">Giant</Badge> : null}
				</p>
				<p className="wrap-anywhere text-muted-foreground">
					<Link
						className={LINK}
						href={missionPath(mission.id)}
						prefetch={false}
					>
						{mission.name}
					</Link>{" "}
					on <MapName {...map} />
				</p>
				{waves ? (
					<p className="text-muted-foreground">{wavesText(waves)}</p>
				) : null}
				{never ? <p>{never}</p> : null}
				{never === null && chancePct !== null ? (
					<p className="font-medium tabular-nums">
						{chanceText(chancePct)} drop chance
					</p>
				) : null}
				{title ? (
					<p className="wrap-anywhere">
						<span className="text-muted-foreground">Called </span>
						{title}
					</p>
				) : null}
				<StatLines label={`Changed stats on ${name}`} stats={stats} />
			</div>
		</li>
	);
}
