// The Deathrun records of the profile's Statistics tab (#4164): the player's
// best time on each map, the newest first. Nothing renders without a time.
import type { DeathrunRecordList } from "@hype/contracts/deathrun";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import Link from "next/link";

import { DeathrunList } from "@/components/stats/deathrun-list";
import {
	DEATHRUN_PATH,
	deathrunHref,
} from "@/components/stats/deathrun-records";
import { countLabel } from "@/lib/format";

import { HEAD_LINK } from "./profile-missions";

const ROWS = 10;

export function ProfileDeathrun({
	data,
	steamId,
}: {
	data: DeathrunRecordList | null;
	steamId: string;
}) {
	if (!data || data.items.length === 0) {
		return null;
	}
	const shown = data.items.slice(0, ROWS);
	return (
		<Card size="sm">
			<CardHeader className="flex items-center justify-between gap-4">
				<CardTitle>Deathrun records</CardTitle>
				<Link className={HEAD_LINK} href={DEATHRUN_PATH}>
					All maps
				</Link>
			</CardHeader>
			<CardContent>
				<DeathrunList inCard records={shown} showPlayer={false} />
				{data.total > shown.length ? (
					<p className="mt-2 flex flex-wrap items-center gap-x-3 text-muted-foreground text-xs">
						{shown.length} of {countLabel(data.total, "time")}
						<Link
							className="inline-flex items-center rounded-sm underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11"
							href={deathrunHref({ q: steamId })}
							prefetch={false}
						>
							See every time
						</Link>
					</p>
				) : null}
			</CardContent>
		</Card>
	);
}
