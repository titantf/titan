// Coinflips, Super Jackpot, lottery, Break the Safe and giveaways in every
// state. Games are played through the API; draws that normally wait for the
// clock run through the same services the cron jobs call, with `now` moved
// past their deadline. Players stake items straight from their inventory.
import {
	BankItemModel,
	CoinflipModel,
	InventoryItemModel,
	LotteryModel,
} from "@hype/db";

import {
	drawExpiredGiveaways,
	listActiveGiveaways,
} from "../../../services/casino/giveaway";
import {
	drawDueLotteries,
	ensureOpenLottery,
} from "../../../services/casino/lottery";
import { ensureActiveSafe } from "../../../services/casino/safe";
import {
	drawDueRounds,
	ensureCurrentRound,
} from "../../../services/coinflip/jackpot";
import { stakeableRows } from "../../../services/inventory/stakeable";
import type { Seeder, SeedUser } from "../context";
import { daysFromNow, rng } from "../context";

/** `n` inventory rows of `u` a game can take (the rows the stake picker offers). */
async function stakeOf(u: SeedUser, n: number): Promise<string[]> {
	const rows = await stakeableRows(u.id);
	return rows.slice(0, n).map((row) => String(row._id));
}

export async function seedCasino(s: Seeder): Promise<void> {
	const r = rng("casino");
	const p = (i: number) => {
		const u = s.players[i];
		if (!u) {
			throw new Error(`No player #${i}`);
		}
		return u;
	};

	// Coinflips: 10 hosted; 5 joined (settled), 1 cancelled, 4 open.
	for (let i = 0; i < 10; i += 1) {
		const host = p(i);
		const items = await stakeOf(host, 1);
		if (items.length === 0) {
			continue;
		}
		await s.attempt(host, "POST", "/coinflip/coinflips", {
			items,
			side: (i % 2) + 1,
		});
		const flip = await CoinflipModel.findOne({ hostId: host.id, ended: false })
			.sort({ number: -1 })
			.lean();
		if (!flip) {
			continue;
		}
		if (i < 5) {
			// A joiner whose stake matches the host's (±3%): the same item from
			// their inventory. The host's copy is held by the coinflip.
			const hostItem = await BankItemModel.findOne({
				locked: true,
				"lockRef.refId": flip._id,
			}).lean();
			const match = hostItem
				? await InventoryItemModel.findOne({
						itemId: hostItem.itemId,
						quantity: { $not: { $lt: 1 } },
						userId: { $in: s.players.slice(10).map((u) => u.id) },
					}).lean()
				: null;
			const joiner = s.players.find((u) => u.id === String(match?.userId));
			if (match && joiner) {
				await s.attempt(
					joiner,
					"POST",
					`/coinflip/coinflips/${flip.number}/join`,
					{
						items: [String(match._id)],
					}
				);
			}
		} else if (i === 5) {
			await s.attempt(
				host,
				"POST",
				`/coinflip/coinflips/${flip.number}/cancel`
			);
		}
	}

	// Super Jackpot: one drawn round, then a live pot.
	const first = await ensureCurrentRound();
	for (const i of [15, 16, 17]) {
		const items = await stakeOf(p(i), 1 + (i % 2));
		if (items.length > 0) {
			await s.attempt(
				p(i),
				"POST",
				`/coinflip/jackpot/rounds/${first.round}/deposit`,
				{
					items,
				}
			);
		}
	}
	await drawDueRounds(daysFromNow(1));
	const live = await ensureCurrentRound();
	for (const i of [18, 19]) {
		const items = await stakeOf(p(i), 1);
		if (items.length > 0) {
			await s.attempt(
				p(i),
				"POST",
				`/coinflip/jackpot/rounds/${live.round}/deposit`,
				{
					items,
				}
			);
		}
	}

	// Lottery: a drawn week, then the current one with tickets + pooled items.
	for (const round of [0, 1]) {
		const lottery = await ensureOpenLottery();
		const id = String(lottery._id);
		for (const i of [20, 21]) {
			const items = await stakeOf(p(i), 1);
			if (items.length > 0) {
				await s.attempt(p(i), "POST", `/casino/lottery/${id}/contribute`, {
					itemIds: items,
				});
			}
		}
		for (let i = 0; i < 12; i += 1) {
			const u = p(i);
			await s.attempt(u, "POST", `/casino/lottery/${id}/tickets`, {
				amount: r.int(1, 5),
				start: 1 + i * 10 + round * 200,
			});
		}
		if (round === 0) {
			const open = await LotteryModel.findById(id).lean();
			await drawDueLotteries(
				new Date((open?.drawAt ?? new Date()).getTime() + 1000)
			);
			// The draw resets lucky coins; top players back up for the live week.
			for (let i = 0; i < 12; i += 1) {
				await s.call(
					s.user("root"),
					"POST",
					`/admin/users/${p(i).id}/balance`,
					{
						amount: 25,
						currency: "luckycoins",
						note: "Weekly lucky coins",
					},
					{ key: `lucky:${i}` }
				);
			}
		}
	}

	// Break the Safe: a few wrong guesses.
	const safe = await ensureActiveSafe();
	for (let i = 0; i < 8; i += 1) {
		await s.attempt(p(i), "POST", "/casino/safe/try", {
			code: r.int(0, 9999),
			safeId: String(safe._id),
		});
	}

	// Giveaways: two ended (drawn), two running.
	const hosts: [SeedUser, string, number][] = [
		[s.user("u02"), "Community night giveaway", 3600],
		[p(22), "Thanks for 1,000 hours!", 7200],
		[s.user("u01"), "Weekend trail drop", 259_200],
		[p(23), "New player starter pack", 604_800],
	];
	for (const [n, [host, title, durationSec]] of hosts.entries()) {
		const items = await stakeOf(host, 1);
		if (items.length === 0) {
			continue;
		}
		await s.attempt(host, "POST", "/casino/giveaways", {
			itemIds: items,
			durationSec,
			maxEntries: n === 3 ? 25 : 0,
			message: "Enter for a chance to win. Good luck everyone!",
			title,
		});
	}
	const active = await listActiveGiveaways();
	const rows = (
		Array.isArray(active)
			? active
			: ((active as { items?: unknown[] }).items ?? [])
	) as {
		id?: string;
		_id?: unknown;
	}[];
	for (const g of rows) {
		const gid = g.id ?? String(g._id);
		for (let i = 24; i < 32; i += 1) {
			await s.attempt(
				p(i % s.players.length),
				"POST",
				`/casino/giveaways/${gid}/join`
			);
		}
	}
	// The two short giveaways end now.
	await drawExpiredGiveaways(new Date(Date.now() + 7201 * 1000));
}
