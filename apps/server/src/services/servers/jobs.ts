// Scheduled work for the servers package (legacy cron scripts
// send_seed.php and save_server_stat.php). Pure service functions so they can
// be unit-tested without the HTTP app.
import {
	GameServerModel,
	HeartbeatSeedModel,
	ProfileModel,
	ServerLiveModel,
} from "@hype/db";
import { toSteam3 } from "@hype/db/lib/steamid";

import { postToFeed } from "../discord-feeds/post";
import { type FeedTarget, feedTarget } from "../discord-feeds/webhooks";
import {
	type DiscordMessage,
	getServersConfig,
	hexColor,
	isDiscordWebhookUrl,
} from "./discord";

/* --------------------------------- seeds ---------------------------------- */

const SEED_DATE = new Intl.DateTimeFormat("en-GB", {
	day: "2-digit",
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	month: "short",
	second: "2-digit",
	timeZone: "UTC",
	year: "numeric",
});

/** "02 Jan 2024, 03:04:05 UTC": when a seed was requested, on Titan's clock. */
export function formatSeedDate(date: Date): string {
	return `${SEED_DATE.format(date)} UTC`;
}

export interface SeedMessageInput {
	countryId: string;
	createdAt: Date;
	flagId: string;
	ping: {
		currentWave: number;
		hostname: string;
		map: string;
		mission: string;
		players: number;
		slots: number;
		totalWaves: number;
	};
	requester: { name: string; steamId: string };
	roleId: string;
	serverAddress: string;
	siteUrl: string;
}

/** Legacy send_seed.php Discord payload. */
export function seedMessage(input: SeedMessageInput): DiscordMessage {
	const { ping } = input;
	let mvm = "";
	if (ping.currentWave !== 0 && ping.totalWaves !== 0) {
		mvm = `\nMission: \`${ping.mission === "" ? "-" : ping.mission}\`\nWave: \`${ping.currentWave} / ${ping.totalWaves}\``;
	}
	let steam3 = input.requester.steamId;
	try {
		steam3 = toSteam3(input.requester.steamId);
	} catch {
		// keep the raw id
	}
	const mention = input.roleId ? `<@&${input.roleId}> ` : "";
	return {
		allowed_mentions: { roles: input.roleId ? [input.roleId] : [] },
		content: `${mention}- ̗̀  :flag_${input.flagId.toLowerCase()}: ${ping.hostname} is Looking for Players!  ̖́-`,
		embeds: [
			{
				color: hexColor("#f7852e"),
				description: `Map: \`${ping.map}\`${mvm}\nRequest By: \`${input.requester.name} (${steam3}) on ${formatSeedDate(input.createdAt)}\``,
				title: `${input.countryId} - ${ping.hostname} (${ping.players} / ${ping.slots})`,
				url: `${input.siteUrl}/servers?connect=${encodeURIComponent(input.serverAddress)}`,
			},
		],
	};
}

/** A call for players that could not go out this long after it is dropped. */
const SEED_STALE_MS = 30 * 60_000;

interface BroadcastOptions {
	fetchImpl?: typeof fetch;
	limit?: number;
	now?: Date;
	/** Where the bot posts; default: the "seeds" channel of the settings. */
	target?: FeedTarget | null;
}

/**
 * Posts one seed request: as the titan.tf bot when the "seeds" feed has a
 * channel (#1339; the webhook of the servers settings then helps out when
 * Discord refuses the bot), else through that webhook. When Discord says
 * "later", the retry job sends it (jobs/discord-feeds.ts). True when it is
 * posted, or will be.
 */
async function postSeed(
	seed: { _id: unknown; createdAt: Date },
	message: DiscordMessage,
	webhook: string,
	{ fetchImpl, now, target = feedTarget("seeds") }: BroadcastOptions
): Promise<boolean> {
	const url = isDiscordWebhookUrl(webhook) ? webhook : null;
	const result = await postToFeed(
		"seeds",
		`seed:${String(seed._id)}`,
		{ ...message },
		{ staleAt: new Date(seed.createdAt.getTime() + SEED_STALE_MS) },
		{
			fallback: url,
			fetchImpl,
			now,
			target: target ?? (url ? { kind: "webhook", url } : null),
		}
	);
	return result === "sent" || result === "queued";
}

/**
 * Broadcast every pending seed request. Each seed is claimed atomically
 * (broadcasted: false → true) before posting, so overlapping runs never
 * announce the same request twice.
 */
export async function broadcastSeeds(options: BroadcastOptions = {}) {
	const config = await getServersConfig();
	const now = options.now ?? new Date();
	let sent = 0;
	let claimed = 0;
	for (let i = 0; i < (options.limit ?? 50); i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential atomic claims
		const seed = await HeartbeatSeedModel.findOneAndUpdate(
			{ broadcasted: false },
			{ $set: { broadcasted: true, broadcastedAt: now } },
			{ returnDocument: "after", sort: { createdAt: 1 } }
		).lean();
		if (!seed) {
			break;
		}
		claimed += 1;
		const [server, ping, profile] = await Promise.all([
			GameServerModel.findById(seed.serverId)
				.select("address countryId flagId")
				.lean(),
			ServerLiveModel.findOne({ serverId: seed.serverId }).lean(),
			ProfileModel.findOne({ steamId: seed.steamId }).select("name").lean(),
		]);
		if (!(server && ping)) {
			continue;
		}
		const ok = await postSeed(
			seed,
			seedMessage({
				countryId: server.countryId,
				createdAt: seed.createdAt,
				flagId: server.flagId,
				ping,
				requester: { name: profile?.name ?? "", steamId: seed.steamId },
				roleId: config.seedRoleId,
				serverAddress: server.address,
				siteUrl: config.siteUrl,
			}),
			config.seedWebhookUrl,
			options
		);
		if (ok) {
			sent += 1;
		}
	}
	return { claimed, sent };
}
