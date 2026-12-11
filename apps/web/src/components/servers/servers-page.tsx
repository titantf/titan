import { Button } from "@hype/ui/components/button";
import { DicesIcon, LogOutIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { LauncherPromo } from "@/components/launcher/launcher-promo";
import { PageContainer } from "@/components/site/page-header";
import { ENV } from "@/env";
import { apiGet, apiGetPublic } from "@/lib/api";
import type { TfClass } from "@/lib/class-avatar";
import { TF_CLASSES } from "@/lib/class-avatar";

import { CostsCard } from "./costs-card";
import { ServerLobby } from "./server-lobby";
import type { BrowserResponse, CostsResponse } from "./types";
import { REGIONS } from "./utils";

const PLACE_RE = /^[A-Z]{2}$/u;

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
	try {
		return await fn();
	} catch {
		return null;
	}
}

/** A class for the lobby figure of a first visit, new on every page load. */
const stockClass = (): TfClass =>
	TF_CLASSES[Math.floor(Math.random() * TF_CLASSES.length)] ?? "soldier";

/** Shared body of /servers and /servers/<region>: the lobby. */
export async function ServersPage({
	region,
	connect,
	place,
	view,
}: {
	region: string;
	connect?: string;
	/** `?place=SG`: the globe's pick, kept in the address. */
	place?: string;
	/** `?view=list`: the dense list instead of the shelves. */
	view?: string;
}) {
	const [initial, costs] = await Promise.all([
		safe(() =>
			apiGet<BrowserResponse>("/api/servers", region ? { region } : undefined)
		),
		safe(() => apiGetPublic<CostsResponse>("/api/servers/costs")),
	]);
	const label =
		region === "dev"
			? "Game version"
			: REGIONS.find((r) => r.slug === region)?.label;
	return (
		<PageContainer className="max-w-7xl space-y-8">
			<h1 className="sr-only">
				{label && region ? `Servers, ${label}` : "Servers"}
			</h1>
			<LauncherPromo variant="compact" />
			<ServerLobby
				connect={connect}
				initial={initial}
				// The 3D figures need the converted models, served only where
				// TF2_ASSETS_DIR points at them (development); elsewhere the class
				// picture stands in and three.js is never loaded.
				live3d={Boolean(ENV.TF2_ASSETS_DIR)}
				place={place && PLACE_RE.test(place) ? place : ""}
				region={region}
				stockClass={stockClass()}
				view={view === "list" ? "list" : "shelves"}
			/>
			<CostsCard costs={costs} />
			<nav
				aria-label="More server tools"
				className="flex flex-wrap justify-center gap-2"
			>
				<Button
					nativeButton={false}
					render={<Link href={"/servers/random" as Route} />}
					size="sm"
					variant="outline"
				>
					<DicesIcon />
					Random join
				</Button>
				<Button
					nativeButton={false}
					render={<Link href={"/servers/disconnects" as Route} />}
					size="sm"
					variant="ghost"
				>
					<LogOutIcon />
					Disconnects
				</Button>
			</nav>
		</PageContainer>
	);
}
