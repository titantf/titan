// Server browser layout from the live views (legacy load_servers.php):
// sections in their legacy order, per-region totals and players per country.
// The views come from ./live (getServerViews).
import { REGION_TITLES } from "./format";
import type { DailyRaidInfo } from "./integrations";
import type { ServerView } from "./live";

export interface BrowserSection {
	key: string;
	/** Render dead servers of this section greyed at the bottom. */
	serverIds: string[];
	title: string;
}

const hasTag = (v: ServerView, tag: string) =>
	v.tags.some((t) => t.toLowerCase().includes(tag));

/**
 * Within a section (legacy): non-full (players + bots < slots) first, then
 * full (== slots), then dead servers of that section.
 */
function orderSection(
	all: ServerView[],
	inSection: (v: ServerView) => boolean,
	includeDead: boolean
): string[] {
	const live = all.filter((v) => v.state && inSection(v));
	const open = live.filter(
		(v) =>
			(v.state?.players ?? 0) + (v.state?.bots ?? 0) < (v.state?.slots ?? 0)
	);
	const full = live.filter(
		(v) =>
			(v.state?.players ?? 0) + (v.state?.bots ?? 0) === (v.state?.slots ?? 0)
	);
	const dead = includeDead ? all.filter((v) => !v.state && inSection(v)) : [];
	return [...open, ...full, ...dead].map((v) => v.serverId);
}

const isLookingForPlayers = (v: ServerView) =>
	Boolean(
		v.state &&
			!v.state.locked &&
			v.state.players + v.state.connecting < v.state.slots &&
			(v.state.players > 0 || v.state.connecting > 0)
	);

const isFull = (v: ServerView) =>
	Boolean(
		v.state &&
			!v.state.locked &&
			v.state.players + v.state.connecting >= v.state.slots
	);

export interface RegionAggregate {
	players: number;
	region: string;
	servers: number;
	slots: number;
	/** Legacy progress width: ratio * 100 + 5 (%), 5 when no slots. */
	width: number;
}

export function regionAggregates(views: ServerView[]): RegionAggregate[] {
	const agg = new Map<string, RegionAggregate>();
	const bump = (region: string, v: ServerView) => {
		const a = agg.get(region) ?? {
			players: 0,
			region,
			servers: 0,
			slots: 0,
			width: 5,
		};
		a.servers += 1;
		if (v.state) {
			a.players += v.state.players + v.state.connecting;
			a.slots += v.state.slots;
		}
		agg.set(region, a);
	};
	for (const v of views) {
		bump("ALL", v);
		bump(v.region, v);
	}
	for (const a of agg.values()) {
		a.width = a.slots > 0 ? (a.players / a.slots) * 100 + 5 : 5;
	}
	return [...agg.values()];
}

/**
 * Build the legacy browser sections. `region` = "" (all), a region_id
 * (SEA/EU/…) or "dev" (servers behind the newest game_version).
 */
export function buildSections(
	views: ServerView[],
	region: string,
	raid: DailyRaidInfo | null
): BrowserSection[] {
	const sections: BrowserSection[] = [];
	const push = (
		key: string,
		title: string,
		pred: (v: ServerView) => boolean,
		includeDead = true
	) => {
		if (!views.some((v) => v.state && pred(v))) {
			return;
		}
		sections.push({
			key,
			serverIds: orderSection(views, pred, includeDead),
			title,
		});
	};

	if (region === "") {
		const lfp = views.some(isLookingForPlayers);
		// Looking for Players: if nobody is seeding, every live server is listed.
		sections.push({
			key: "lfp",
			serverIds: views
				.filter((v) => v.state && (!lfp || isLookingForPlayers(v)))
				.map((v) => v.serverId),
			title: "Looking for Players",
		});
		if (views.some(isFull)) {
			sections.push({
				key: "full",
				serverIds: views.filter(isFull).map((v) => v.serverId),
				title: "Full",
			});
		}
		push("featured", "Featured", (v) => v.featured);
		push("new", "Newly Launched", (v) => hasTag(v, "new"), false);
		if (raid?.gamemode) {
			push("dailyraid", "Daily Raids", (v) => v.dailyRaid, false);
		}
		push("highperformance", "High Performance", (v) =>
			hasTag(v, "highperformance")
		);
		push("machineattacks", "Machine Attacks", (v) =>
			hasTag(v, "machineattacks")
		);
		push("mvm", "Mann vs Machine", (v) => hasTag(v, "mvm"));
	}

	if (region === "dev") {
		let latest = "";
		for (const v of views) {
			const gv = v.state?.gameVersion ?? "";
			if (gv.localeCompare(latest, undefined, { numeric: true }) > 0) {
				latest = gv;
			}
		}
		sections.push({
			key: "dev",
			serverIds: views
				.filter(
					(v) =>
						!v.state ||
						v.state.gameVersion.localeCompare(latest, undefined, {
							numeric: true,
						}) < 0
				)
				.map((v) => v.serverId),
			title: "Game Version",
		});
		return sections;
	}

	for (const [regionId, title] of Object.entries(REGION_TITLES)) {
		if (region === "" || region === regionId) {
			push(`region-${regionId}`, title, (v) => v.region === regionId);
		}
	}
	return sections;
}

/** Map markers: server count per country_id (legacy SG/FR/DE/FI/NY/VA). */
export function countryCounts(views: ServerView[]): Record<string, number> {
	const out: Record<string, number> = {};
	for (const v of views) {
		if (v.countryId) {
			out[v.countryId] = (out[v.countryId] ?? 0) + 1;
		}
	}
	return out;
}
