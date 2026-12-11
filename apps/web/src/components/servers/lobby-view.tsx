"use client";

import type { FavoriteServerDto } from "@hype/contracts/push";
import { useRef, useState } from "react";

import { useCarousel } from "@/components/core/step-player/use-carousel";
import type { TfClass } from "@/lib/class-avatar";
import type { Row } from "./browser-model";
import { bestRow, places } from "./browser-model";
import { livePick } from "./lobby/lobby-look";
import {
	connectionSentence,
	featuredRows,
	findSelf,
	flankSlots,
	liveCounts,
	scopeRows,
	stageDeck,
	topMode,
} from "./lobby/lobby-model";
import type { StageBackdrop } from "./lobby/lobby-stage";
import { LobbyStage } from "./lobby/lobby-stage";
import { PhoneBar, PlayPanel, StartServerPanel } from "./lobby/play-panel";
import { SquadFaces, SquadFlanks } from "./lobby/squad-flanks";
import { StageNumbers } from "./lobby/stage-numbers";
import { useLobbyLook } from "./lobby/use-lobby-look";
import type { LobbyMe } from "./lobby/you-figure";
import { YouFigure } from "./lobby/you-figure";
import type { PickerView } from "./lobby-picker";
import { LobbyPicker, PICKER_ID } from "./lobby-picker";
import { locationOf } from "./locations";
import { modeCover } from "./modes";
import { isOnline } from "./server-status";
import { lobbyShelves } from "./shelves-model";
import type { BrowserSection, ServerView } from "./types";
import { useArrivals } from "./use-arrivals";
import { serverName } from "./utils";

const RENOWN_URL = "https://renown.tf/";

export interface LobbyViewProps {
	coverOf: (row: Row) => string;
	favorites: ReadonlyMap<string, FavoriteServerDto>;
	/** The converted 3D models are served here. */
	live3d: boolean;
	me: LobbyMe | null;
	onPlace: (code: string | null) => void;
	onView: (view: PickerView) => void;
	place: string;
	/** Legacy region page slug ("asia", "dev"), "" for all. */
	region: string;
	/** Every server, as rows with your ping (browser-model `toRows`). */
	rows: readonly Row[];
	sections: readonly BrowserSection[];
	servers: readonly ServerView[];
	/** The figure's class for a first visit or a signed-out visitor. */
	stockClass: TfClass;
	view: PickerView;
}

/**
 * The servers page as a game lobby, drawn from plain props (the data lives
 * in server-lobby.tsx). The stage on top is the lobby: YOU in the middle,
 * your squad on the flanks, the server on the stage behind, and PLAY.
 * Everything under it picks what the stage shows.
 */
export function LobbyView(props: LobbyViewProps) {
	const { rows, servers, sections, region, place, me, favorites } = props;
	const stageRef = useRef<HTMLElement>(null);
	const inRegion = scopeRows(rows, { place: "", region, sections });
	const scoped = place
		? scopeRows(inRegion, { place, region: "", sections: [] })
		: inRegion;
	const online = scoped.filter(isOnline);

	const self = findSelf(servers, me?.steamId);
	const { look, setClass, setTeam } = useLobbyLook({
		fallback: props.stockClass,
		live: livePick(self?.player),
		steamId: me?.steamId ?? null,
	});

	const [pickedId, setPickedId] = useState<string | null>(null);
	const picked = online.find((r) => r.server.serverId === pickedId) ?? null;
	const featured = featuredRows(scoped);
	const deck = stageDeck(featured, picked);
	const carousel = useCarousel(deck.rows.length);
	const current = deck.rows[carousel.at] ?? null;

	const shelves = lobbyShelves(scoped, {
		favorites: [...favorites.keys()],
		playingOn: self?.server.serverId ?? null,
	});
	const arrivals = useArrivals(online.map((r) => r.server.serverId));
	const quick = bestRow(scoped);
	const slots = flankSlots(current?.server ?? null, me?.steamId);
	const counts = liveCounts(scoped);
	const nearest = places(inRegion);

	const pick = (row: Row) => {
		setPickedId(row.server.serverId);
		carousel.setStep(stageDeck(featured, row).at);
		carousel.setPlaying(false);
		const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		stageRef.current?.scrollIntoView({
			behavior: still ? "auto" : "smooth",
			block: "start",
		});
	};
	const changeServer = () => {
		const first = document.querySelector<HTMLElement>(
			`#${PICKER_ID} .server-card-pick, #${PICKER_ID} input`
		);
		document
			.querySelector<HTMLElement>(`#${PICKER_ID}`)
			?.scrollIntoView({ block: "start" });
		first?.focus({ preventScroll: true });
	};

	const backdrops: StageBackdrop[] =
		deck.rows.length > 0
			? deck.rows.map((r) => ({
					key: r.server.serverId,
					src: props.coverOf(r),
				}))
			: [{ key: "empty", src: modeCover(topMode(rows)) }];

	return (
		<div className="space-y-10 pb-28 md:pb-0">
			<LobbyStage
				at={current ? carousel.at : 0}
				backdrops={backdrops}
				carousel={deck.rows.length > 1 ? carousel : null}
				labelOf={(i) => {
					const row = deck.rows[i];
					const at = `Server ${i + 1} of ${deck.rows.length}`;
					return row ? `${at}: ${serverName(row.server)}` : at;
				}}
				left={<SquadFlanks side="left" slots={slots} />}
				mode={current?.mode.key ?? topMode(rows)}
				numbers={
					<StageNumbers
						connection={connectionSentence(nearest)}
						onClearPlace={() => props.onPlace(null)}
						place={place ? (locationOf(place)?.label ?? place) : null}
						players={counts.players}
						servers={counts.servers}
					/>
				}
				panel={
					current ? (
						<PlayPanel
							className="max-md:hidden"
							onChangeServer={changeServer}
							quick={quick}
							row={current}
						/>
					) : (
						<StartServerPanel
							favorites={favorites}
							rows={inRegion}
							signedIn={me !== null}
						/>
					)
				}
				right={<SquadFlanks side="right" slots={slots} />}
				stageRef={stageRef}
				you={
					<YouFigure
						live3d={props.live3d}
						look={look}
						me={me}
						onClass={setClass}
						onTeam={setTeam}
						playingOn={self ? serverName(self.server) : null}
					>
						<SquadFaces slots={slots} />
					</YouFigure>
				}
			/>

			<LobbyPicker
				arrivals={arrivals}
				coverOf={props.coverOf}
				favorites={favorites}
				listRows={scoped}
				onPick={pick}
				onPlace={props.onPlace}
				onView={props.onView}
				place={place}
				places={nearest}
				shelves={shelves}
				signedIn={me !== null}
				view={props.view}
			/>

			<p className="text-muted-foreground text-center text-sm">
				Looking for Mann vs. Machine? It now runs on{" "}
				<a
					className="text-foreground font-medium underline-offset-4 hover:underline"
					href={RENOWN_URL}
					rel="noopener"
					target="_blank"
				>
					Renown
				</a>
				.
			</p>

			{current ? <PhoneBar quick={quick} row={current} /> : null}
		</div>
	);
}
