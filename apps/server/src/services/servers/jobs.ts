// Scheduled work for the servers package (legacy cron scripts
// send_seed.php and save_server_stat.php). Pure service functions so they can
// be unit-tested without the HTTP app.
import {
	GameServerModel,
	HeartbeatSeedModel,
	type mongoose,
	ProfileModel,
	ServerLiveModel,
} from "@hype/db";
import { toSteam3 } from "@hype/db/lib/steamid";

import {
	type PostClaim,
	type PostResult,
	postToFeed,
} from "../discord-feeds/post";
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

const CODE_BREAKERS = /[`\r\n]+/g;

/** Text between backticks: one of its own, or a new line, would end them. */
const inCode = (text: string): string =>
	text.replace(CODE_BREAKERS, (found) => (found.includes("`") ? "'" : " "));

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
				description: `Map: \`${ping.map}\`${mvm}\nRequest By: \`${inCode(input.requester.name)} (${steam3}) on ${formatSeedDate(input.createdAt)}\``,
				title: `${input.countryId} - ${ping.hostname} (${ping.players} / ${ping.slots})`,
				url: `${input.siteUrl}/servers?connect=${encodeURIComponent(input.serverAddress)}`,
			},
		],
	};
}

/** A call for players that could not go out this long after it is dropped. */
const SEED_STALE_MS = 30 * 60_000;
const seedStaleAt = (seed: { createdAt: Date }) =>
	new Date(seed.createdAt.getTime() + SEED_STALE_MS);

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
 * "later", the retry job sends it (jobs/discord-feeds.ts).
 */
async function postSeed(
	seed: { _id: unknown; createdAt: Date },
	message: DiscordMessage,
	{ claim, webhook }: { claim: PostClaim; webhook: string },
	{ fetchImpl, now, target = feedTarget("seeds") }: BroadcastOptions
): Promise<PostResult> {
	const url = isDiscordWebhookUrl(webhook) ? webhook : null;
	return await postToFeed(
		"seeds",
		`seed:${String(seed._id)}`,
		{ ...message },
		{ claim, staleAt: seedStaleAt(seed) },
		{
			fallback: url,
			fetchImpl,
			now,
			target: target ?? (url ? { kind: "webhook", url } : null),
		}
	);
}

/** Takes a call for players. False when another run did. */
async function claimSeed(
	seed: { _id: mongoose.Types.ObjectId },
	now: Date,
	session: mongoose.ClientSession | null
): Promise<boolean> {
	const { modifiedCount } = await HeartbeatSeedModel.updateOne(
		{ _id: seed._id, broadcasted: false },
		{ $set: { broadcasted: true, broadcastedAt: now } },
		{ session: session ?? undefined }
	);
	return modifiedCount > 0;
}

/**
 * Broadcast every pending seed request. Each seed is claimed (broadcasted:
 * false → true) together with its post, so overlapping runs never announce the
 * same request twice, and one that failed is tried by the next run while the
 * call is fresh.
 */
export async function broadcastSeeds(options: BroadcastOptions = {}) {
	const config = await getServersConfig();
	const now = options.now ?? new Date();
	let sent = 0;
	let claimed = 0;
	for (let i = 0; i < (options.limit ?? 50); i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential atomic claims
		const seed = await HeartbeatSeedModel.findOne({ broadcasted: false })
			.sort({ createdAt: 1 })
			.lean();
		if (!seed) {
			break;
		}
		const [server, ping, profile] = await Promise.all([
			GameServerModel.findById(seed.serverId)
				.select("address countryId flagId")
				.lean(),
			ServerLiveModel.findOne({ serverId: seed.serverId }).lean(),
			ProfileModel.findOne({ steamId: seed.steamId }).select("name").lean(),
		]);
		if (!(server && ping) || seedStaleAt(seed) <= now) {
			claimed += Number(await claimSeed(seed, now, null));
			continue;
		}
		const result = await postSeed(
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
			{
				claim: (session) => claimSeed(seed, now, session),
				webhook: config.seedWebhookUrl,
			},
			options
		);
		if (result === "duplicate") {
			continue; // another run took it
		}
		claimed += 1;
		if (result === "sent" || result === "queued") {
			sent += 1;
		}
	}
	return { claimed, sent };
}
