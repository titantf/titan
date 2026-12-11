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
import type { DiscordMessage } from "./discord";
import { getServersConfig, hexColor, postWebhook } from "./discord";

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

/**
 * Broadcast every pending seed request. Each seed is claimed atomically
 * (broadcasted: false → true) before posting, so overlapping runs never
 * announce the same request twice.
 */
export async function broadcastSeeds(
	options: { fetchImpl?: typeof fetch; limit?: number; now?: Date } = {}
) {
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
		if (!(server && ping && config.seedWebhookUrl)) {
			continue;
		}
		const ok = await postWebhook(
			config.seedWebhookUrl,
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
			options.fetchImpl,
			"servers.seed"
		);
		if (ok) {
			sent += 1;
		}
	}
	return { claimed, sent };
}
