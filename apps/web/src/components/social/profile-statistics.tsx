"use client";

// The Statistics tab of a profile. Its numbers come with the profile; the
// records of the Legends hunt, the MvM missions and Deathrun are read when the
// tab is opened, or by the server for the tab's own address (#1459).
import type { DeathrunRecordList } from "@hype/contracts/deathrun";
import type { LegendPlayerStats } from "@hype/contracts/legends-stats";
import type { PlayerMissionTimes } from "@hype/contracts/mission-times";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";

import { QueryError } from "@/components/site/query-state";
import type { ProfileView } from "@/components/social/types";
import { ApiError, api } from "@/lib/api-client";

import { ProfileDeathrun } from "./profile-deathrun";
import { ProfileLegends } from "./profile-legends";
import { ProfileMissions } from "./profile-missions";
import { ProfileStats } from "./profile-stats";

/** Null for a part the player has not, or that is off or hidden. */
export interface ProfileRecords {
	deathrun: DeathrunRecordList | null;
	legends: LegendPlayerStats | null;
	missions: PlayerMissionTimes | null;
}

/** What is off or hidden (403, 404) shows nothing; any other failure is one. */
function orNone<T>(read: Promise<T>): Promise<T | null> {
	return read.catch((error: unknown) => {
		if (
			error instanceof ApiError &&
			(error.status === 403 || error.status === 404)
		) {
			return null;
		}
		throw error;
	});
}

async function readRecords(steamId: string): Promise<ProfileRecords> {
	const [deathrun, legends, missions] = await Promise.all([
		orNone(
			api.get<DeathrunRecordList>(`/api/social/profiles/${steamId}/deathrun`)
		),
		orNone(
			api.get<LegendPlayerStats>(`/api/legends/stats/players/${steamId}`, {
				unit: "hour",
			})
		),
		orNone(
			api.get<PlayerMissionTimes>(`/api/social/profiles/${steamId}/missions`)
		),
	]);
	return { deathrun, legends, missions };
}

export function ProfileStatistics({
	first,
	profile,
}: {
	/** What the server read, when the page opened on this tab. */
	first?: ProfileRecords;
	profile: ProfileView;
}) {
	const { steamId } = profile.user;
	const { data, error, refetch } = useQuery({
		initialData: first,
		queryFn: () => readRecords(steamId),
		queryKey: ["social", "profile-records", steamId],
	});
	if (data) {
		return (
			<ProfileStats
				deathrun={<ProfileDeathrun data={data.deathrun} steamId={steamId} />}
				legends={<ProfileLegends data={data.legends} />}
				missions={<ProfileMissions data={data.missions} steamId={steamId} />}
				profile={profile}
			/>
		);
	}
	// The rest of the tab is already here: only the records wait.
	return (
		<ProfileStats
			legends={
				error ? (
					<QueryError
						error={error}
						onRetry={() => refetch()}
						title="Couldn't load these records"
					/>
				) : (
					<div aria-busy="true">
						<span className="sr-only">Loading the records</span>
						<Skeleton className="h-40 w-full rounded-2xl" />
					</div>
				)
			}
			profile={profile}
		/>
	);
}
