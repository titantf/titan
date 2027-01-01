// What the game servers cost a month, priced from the public Azure Retail
// Prices API (./retail-prices.ts) for each machine's VM size, OS disk and
// region in ./game-machines.ts, and stored in `server_cost_months`
// (titantf/titan#954). Run daily by the server-cost-sync job and at each
// deploy, which uses the day's prices again; no Azure sign-in.
//
// Each machine is matched to the game servers whose address resolves to one
// of its public IPs, so the per-server lines follow the addresses.
import { GameServerModel, ServerCostMonthModel } from "@hype/db";
import { startOfMonth } from "./format";
import { GAME_MACHINES, type GameMachine } from "./game-machines";
import { hostOf, ipOf } from "./geo-country";
import {
	fetchDiskMonthly,
	fetchVmHourly,
	HOURS_PER_MONTH,
} from "./retail-prices";

/** "YYYY-MM" of a date, UTC. */
export const monthOf = (at: Date) => at.toISOString().slice(0, 7);

/** First and last moment of the UTC month of `now`. */
export function monthRange(now: Date): { end: Date; next: Date; start: Date } {
	const start = startOfMonth(now);
	const next = new Date(
		Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)
	);
	return { end: new Date(next.getTime() - 1), next, start };
}

/** Share of the UTC month of `now` that has gone (0 to 1). */
export function monthGone(now: Date): number {
	const { next, start } = monthRange(now);
	const gone =
		(now.getTime() - start.getTime()) / (next.getTime() - start.getTime());
	return Math.min(1, Math.max(0, gone));
}

export interface CostMachine {
	/** Monthly list price of the machine (VM and OS disk), US dollars. */
	cost: number;
	location: string;
	name: string;
	publicIps: string[];
	serverIds: string[];
	/** VM size and disk the price is for (`specOf`). */
	spec: string;
}

/**
 * How long a deploy uses prices again instead of asking Azure (#3820): longer
 * than the day between two daily runs, so only a missed run makes it ask.
 */
export const REUSE_PRICES_MS = 26 * 3_600_000;

/** What a machine's price depends on besides its region. */
export const specOf = ({ disk, size }: GameMachine) =>
	`${size} ${disk.sku} ${disk.gb}`;

/** Monthly price of a machine from its VM hourly and disk monthly prices. */
export const machineMonthly = (vmHourly: number, diskMonthly: number) =>
	vmHourly * HOURS_PER_MONTH + diskMonthly;

/** Prices every machine, asking the price list once per VM size and disk. */
export async function priceMachines(
	machines: readonly GameMachine[],
	prices = { disk: fetchDiskMonthly, vm: fetchVmHourly }
): Promise<CostMachine[]> {
	const asked = new Map<string, Promise<number>>();
	const once = (key: string, ask: () => Promise<number>) => {
		let price = asked.get(key);
		if (!price) {
			price = ask();
			asked.set(key, price);
		}
		return price;
	};
	return await Promise.all(
		machines.map(async (m) => {
			const [vm, disk] = await Promise.all([
				once(`vm ${m.region} ${m.size}`, () => prices.vm(m.region, m.size)),
				once(`disk ${m.region} ${m.disk.sku} ${m.disk.gb}`, () =>
					prices.disk(m.region, m.disk.sku, m.disk.gb)
				),
			]);
			return {
				cost: machineMonthly(vm, disk),
				location: m.region,
				name: m.name,
				publicIps: [...m.publicIps],
				serverIds: [],
				spec: specOf(m),
			};
		})
	);
}

interface PriceList {
	machines: CostMachine[];
	readAt: Date;
}

/**
 * The prices stored for the month of `now`, or for the month before while the
 * new one has none, when they were read less than `REUSE_PRICES_MS` ago for
 * exactly these machines; else null.
 */
async function storedPrices(
	now: Date,
	machines: readonly GameMachine[]
): Promise<PriceList | null> {
	const lastMonth = monthOf(new Date(monthRange(now).start.getTime() - 1));
	const row = await ServerCostMonthModel.findOne({
		month: { $in: [monthOf(now), lastMonth] },
	})
		.sort({ month: -1 })
		.lean();
	if (!row || now.getTime() - row.fetchedAt.getTime() >= REUSE_PRICES_MS) {
		return null;
	}
	const stored = new Map(row.machines.map((m) => [m.name, m]));
	if (stored.size !== machines.length) {
		return null;
	}
	const out: CostMachine[] = [];
	for (const m of machines) {
		const old = stored.get(m.name);
		if (!old || old.location !== m.region || old.spec !== specOf(m)) {
			return null;
		}
		out.push({
			cost: old.cents / 100,
			location: m.region,
			name: m.name,
			publicIps: [...m.publicIps],
			serverIds: [],
			spec: old.spec,
		});
	}
	return { machines: out, readAt: row.fetchedAt };
}

/** Puts each enabled game server on the machine its address resolves to. */
export async function matchServers(machines: CostMachine[]): Promise<void> {
	const byIp = new Map<string, CostMachine>();
	for (const m of machines) {
		for (const ip of m.publicIps) {
			byIp.set(ip, m);
		}
	}
	if (byIp.size === 0) {
		return;
	}
	const servers = await GameServerModel.find({ enabled: true })
		.select("address")
		.lean<{ _id: unknown; address: string }[]>();
	const ips = await Promise.all(servers.map((s) => ipOf(hostOf(s.address))));
	servers.forEach((s, i) => {
		const machine = byIp.get(ips[i] ?? "");
		if (machine) {
			machine.serverIds.push(String(s._id));
		}
	});
}

const cents = (usd: number) => Math.round(usd * 100);

/**
 * Writes the month's row. `reuse` (a deploy) takes the prices of the last
 * hours again when there are any; the cost so far and each machine's game
 * servers are always worked out anew.
 */
export async function syncServerCosts({
	machines = GAME_MACHINES,
	now = new Date(),
	price = priceMachines,
	reuse = false,
}: {
	machines?: readonly GameMachine[];
	now?: Date;
	price?: (machines: readonly GameMachine[]) => Promise<CostMachine[]>;
	reuse?: boolean;
} = {}): Promise<{
	machines: number;
	monthlyCents: number;
	month: string;
	servers: number;
}> {
	const month = monthOf(now);
	const stored = reuse ? await storedPrices(now, machines) : null;
	const priced = stored?.machines ?? (await price(machines));
	await matchServers(priced);
	const monthly = priced.reduce((sum, m) => sum + m.cost, 0);
	await ServerCostMonthModel.updateOne(
		{ month },
		{
			$set: {
				actualCents: cents(monthly * monthGone(now)),
				currency: "USD",
				fetchedAt: stored?.readAt ?? now,
				forecastCents: cents(monthly),
				machines: priced.map(({ cost, ...m }) => ({
					...m,
					cents: cents(cost),
				})),
				sharedCents: 0,
			},
		},
		{ upsert: true }
	);
	return {
		machines: priced.length,
		month,
		monthlyCents: cents(monthly),
		servers: priced.reduce((n, m) => n + m.serverIds.length, 0),
	};
}
