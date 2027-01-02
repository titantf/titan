import { PLAY_LIVE_PATH, type PlayLive } from "@hype/contracts/play-live";
import { cookies } from "next/headers";
import type { ComponentProps, ComponentType } from "react";

import { PetTripsNow } from "@/components/pets/expeditions/pet-trips-now";
import {
	backdropsFor,
	MENU_COOKIE,
	sentBackdrop,
} from "@/components/servers/lobby/menu-backdrops";
import { PageContainer } from "@/components/site/page-header";
import { PageSponsor } from "@/components/sponsor/page-sponsor";
import { ENV } from "@/env";
import { apiGet, apiGetPublic } from "@/lib/api";
import { TF_CLASSES, type TfClass } from "@/lib/class-avatar";

import type { ServerLobby } from "./server-lobby";
import type { BrowserResponse } from "./types";

/** A class for the figure of a first visit, new on every page load. */
const stockClass = (): TfClass =>
	TF_CLASSES[Math.floor(Math.random() * TF_CLASSES.length)] ?? "soldier";

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
	try {
		return await fn();
	} catch {
		return null;
	}
}

/**
 * Shared body of /servers and /servers/<region>: the one Play page, a stage
 * with you, the playlists and PLAY, the server list, parties and the launcher
 * (play/play-view.tsx). It has no tabs.
 */
export async function ServersPage({
	lobby: Lobby,
	region,
	connect,
	season = null,
}: {
	/** `ServerLobby`, or `ServerLobbyLater` on a route that has other pages too. */
	lobby: ComponentType<ComponentProps<typeof ServerLobby>>;
	region: string;
	connect?: string;
	/** `?season=halloween` shows the Halloween dress at any time. */
	season?: string | null;
}) {
	// The live cards on top (legend, raid, goal) paint from this first read
	// of the shared live feed, then poll on their own (play/live-now.tsx).
	const [initial, live] = await Promise.all([
		safe(() =>
			apiGet<BrowserResponse>("/api/servers", region ? { region } : undefined)
		),
		safe(() => apiGetPublic<PlayLive>(PLAY_LIVE_PATH, {}, { revalidate: 15 })),
	]);
	const menu = sentBackdrop(
		(await cookies()).get(MENU_COOKIE)?.value,
		backdropsFor(new Date(), season)
	);
	return (
		<PageContainer className="max-w-7xl">
			<PetTripsNow className="mb-6" />
			<Lobby
				connect={connect}
				initial={initial}
				live={live}
				// The 3D figure needs the converted models, served where
				// TF2_ASSETS_DIR points at them; elsewhere the class picture
				// stands in and three.js is never loaded.
				live3d={Boolean(ENV.TF2_ASSETS_DIR)}
				menu={menu}
				region={region}
				sponsor={<PageSponsor surface="play" />}
				stockClass={stockClass()}
			/>
		</PageContainer>
	);
}
