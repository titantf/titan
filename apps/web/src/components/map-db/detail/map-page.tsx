import type { DeathrunRecordList } from "@hype/contracts/deathrun";
import type { InterestedState } from "@hype/contracts/interested";
import type { MapDetail } from "@hype/contracts/maps";

import { WantBlock } from "@/components/servers/interested/want-later";
import type { ServerView } from "@/components/servers/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { PageThread } from "@/components/social/page-thread";

import { modePainting } from "../mode-meta";
import { buildHeatLayers } from "./heat";
import { MapActions } from "./map-actions";
import { MapActivity } from "./map-activity";
import { MapClasses } from "./map-classes";
import { MapDeathrun } from "./map-deathrun";
import { MapFeedback } from "./map-feedback";
import { MapField } from "./map-field";
import { MapHero } from "./map-hero";
import { MapNumbers } from "./map-numbers";
import { MapRecords, MapTopPlayers } from "./map-players";
import { MapRatingPanel } from "./map-rating";
import { MapScreenshots } from "./map-screenshots";
import { MapRotation, MapServers } from "./map-servers";
import { MapVersions, OldVersionNotice } from "./map-versions";
import {
	hasPlayStats,
	heroShots,
	isSurvival,
	missionsMapOf,
} from "./view-model";

/**
 * The map's page. Draws only what it is given: the map record and the
 * servers running it now (null when their list did not answer). Heat points
 * are binned here, on the server, so the browser gets grid cells instead of
 * thousands of points.
 */
export function MapPage({
	deathrun = null,
	detail,
	me,
	own,
	servers,
	rotating = null,
	want,
}: {
	/** The records of a Deathrun map; null for every other map. */
	deathrun?: DeathrunRecordList | null;
	detail: MapDetail;
	/** The SteamID64 of the viewer, and their own times on a Deathrun map. */
	me?: string | null;
	own?: DeathrunRecordList["items"];
	servers: ServerView[] | null;
	/** Servers with the map in their rotation; null when unknown. */
	rotating?: ServerView[] | null;
	/** Who wants to play it; without it the browser asks. */
	want?: InterestedState;
}) {
	const { overview } = detail;
	const heat =
		overview && detail.heat
			? buildHeatLayers(detail.heat, {
					height: overview.shot.height,
					posX: overview.posX,
					posY: overview.posY,
					rotate: overview.rotate,
					scale: overview.scale,
					width: overview.shot.width,
				})
			: null;
	// No stats at all (a map nobody played yet): the numbers panel says so
	// once, instead of five empty panels saying it again.
	const quiet =
		!(hasPlayStats(detail) || heat) &&
		detail.byClass.length === 0 &&
		detail.topPlayers.length === 0 &&
		detail.records.length === 0;
	const side = (
		<MapRatingPanel rating={detail.rating} versions={detail.versions} />
	);

	return (
		<PageContainer className="max-w-6xl space-y-4">
			<BackLink className="mb-0" href="/maps">
				Maps
			</BackLink>
			<MapHero
				creators={detail.creators}
				mode={detail.mode}
				name={detail.name}
				painting={modePainting(detail.mode)}
				shots={heroShots(detail.shots)}
				title={detail.title}
			/>
			<MapActions
				addedAt={detail.addedAt}
				downloadUrl={detail.downloadUrl}
				map={detail.name}
				missionsMap={missionsMapOf(detail)}
				playersNow={detail.playersNow}
				servers={servers}
				serversNow={detail.serversNow}
				workshopId={detail.workshopId}
			/>
			<WantBlock initial={want} target={{ kind: "map", map: detail.name }} />
			<OldVersionNotice detail={detail} />
			{detail.description ? (
				<p className="max-w-prose whitespace-pre-line px-1 text-[15px] text-muted-foreground">
					{detail.description}
				</p>
			) : null}
			<MapNumbers detail={detail} />
			<MapVersions detail={detail} />
			{overview ? (
				<div className="grid items-start gap-4 lg:grid-cols-3">
					<div className="min-w-0 lg:col-span-2">
						<MapField
							heat={heat}
							picture={{
								height: overview.shot.height,
								tint: overview.shot.tint,
								url: overview.shot.url,
								width: overview.shot.width,
							}}
							title={detail.title}
						/>
					</div>
					<div className="min-w-0 space-y-4">{side}</div>
				</div>
			) : (
				side
			)}
			<MapScreenshots map={{ name: detail.name, title: detail.title }} />
			<MapActivity byHour={detail.byHour} daily={detail.daily} />
			{quiet ? null : (
				// Columns by the room beside the sidebar, not by the screen.
				<div className="@container">
					<div className="grid @2xl:grid-cols-2 @5xl:grid-cols-3 items-start gap-4">
						<MapClasses
							byClass={detail.byClass}
							survival={isSurvival(detail.mode)}
						/>
						<MapTopPlayers
							players={detail.topPlayers}
							survival={isSurvival(detail.mode)}
						/>
						<div className="@2xl:col-span-2 @5xl:col-span-1 min-w-0">
							<MapRecords
								missionsMap={missionsMapOf(detail)}
								records={detail.records}
							/>
						</div>
					</div>
				</div>
			)}
			<MapDeathrun data={deathrun} map={detail.name} me={me} own={own} />
			<MapServers map={detail.name} servers={servers} />
			<MapRotation servers={rotating} />
			<PageThread id={detail.name} type="map" />
			<MapFeedback name={detail.name} />
		</PageContainer>
	);
}
