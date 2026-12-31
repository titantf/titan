// What the game servers cost this month vs what supporters paid this month
// (titantf/titan#954): the Play page card and the Titan+ goal.
//
// Cost: the current month's `server_cost_months` row, priced from Azure list
// prices by the server-cost-sync job (./cost-sync.ts); last month's prices
// until that job has run in a new month (#5899). The goal is the monthly cost.
// Raised: every supporter payment this month, in US dollars at the stored rate
// of its day (../commerce/raised.ts).
import { placedServerName } from "@hype/contracts/server-name";
import type {
	ServerCostLine,
	ServerCostsResponse,
} from "@hype/contracts/servers";
import { GameServerModel, ServerCostMonthModel } from "@hype/db";

import { loadRates } from "../commerce/fx-rates";
import { paymentsBetween, sumRaised } from "../commerce/raised";
import { monthGone, monthOf, monthRange } from "./cost-sync";
import { CONNECT_TARGET_RE } from "./format";
import { regionCountry } from "./game-machines";
import { liveHostnames } from "./live-names";

const MIN_BAR_PERCENT = 5;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Major → minor units (cents), rounded: money on the wire is integer cents. */
export const toMinorUnits = (major: number) => Math.round(major * 100);

/**
 * The bar against what the servers really cost this month, or nothing:
 * without a real cost (`null`, or not above 0) there is no goal to show, so
 * `available` is false and every goal figure is 0.
 */
export function costProgress(
	raised: number,
	monthlyCost: number | null
): Pick<
	ServerCostsResponse,
	"available" | "goal" | "goalCents" | "percent" | "width"
> {
	if (monthlyCost === null || !(monthlyCost > 0)) {
		return { available: false, goal: 0, goalCents: 0, percent: 0, width: 0 };
	}
	const goal = round2(monthlyCost);
	const percent = Math.max(0, (raised / goal) * 100);
	return {
		available: true,
		goal,
		goalCents: toMinorUnits(goal),
		percent,
		width: Math.min(100, Math.max(MIN_BAR_PERCENT, percent)),
	};
}

/** A server's public name, "[HK] x1000": never its address. */
export function publicServerName(
	alias: string | null | undefined,
	hostname: string | null | undefined
): string {
	const named = alias?.trim() ?? "";
	if (named && !CONNECT_TARGET_RE.test(named)) {
		return placedServerName(named);
	}
	return placedServerName(hostname ?? "") || "Game server";
}

interface MachineRow {
	cents?: number | null;
	/** Azure region of the machine ("eastus"). */
	location?: string | null;
	serverIds?: string[] | null;
}

/** Each game server's country, from the Azure region of its machine. */
export function countryByServer(machines: MachineRow[]): Map<string, string> {
	const countries = new Map<string, string>();
	for (const m of machines) {
		const country = regionCountry(m.location);
		for (const id of m.serverIds ?? []) {
			if (country && !countries.has(id)) {
				countries.set(id, country);
			}
		}
	}
	return countries;
}

/**
 * Cost per game server: each machine's cost split evenly between the game
 * servers on it. Machines with no game server on them count as shared.
 */
export function splitByServer(machines: MachineRow[]): {
	perServer: Map<string, number>;
	unmatched: number;
} {
	const perServer = new Map<string, number>();
	let unmatched = 0;
	for (const m of machines) {
		const cents = m.cents ?? 0;
		const ids = [...new Set(m.serverIds ?? [])];
		if (ids.length === 0) {
			unmatched += cents;
			continue;
		}
		const share = Math.floor(cents / ids.length);
		ids.forEach((id, i) => {
			// The first server takes the odd cents so the parts add up.
			const part = i === 0 ? cents - share * (ids.length - 1) : share;
			perServer.set(id, (perServer.get(id) ?? 0) + part);
		});
	}
	return { perServer, unmatched };
}

async function serverLines(
	perServer: Map<string, number>,
	countries: Map<string, string>
): Promise<ServerCostLine[]> {
	if (perServer.size === 0) {
		return [];
	}
	const [rows, hostnames] = await Promise.all([
		GameServerModel.find({ _id: { $in: [...perServer.keys()] } })
			.select("alias countryId")
			.lean<{ _id: unknown; alias?: string; countryId?: string }[]>(),
		liveHostnames(),
	]);
	return rows
		.map((s) => {
			const id = String(s._id);
			return {
				cents: perServer.get(id) ?? 0,
				countryId:
					countries.get(id) ?? (s.countryId ?? "").trim().toUpperCase(),
				id,
				name: publicServerName(s.alias, hostnames.get(id)),
			};
		})
		.sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}

const storedMonth = (month: string) =>
	ServerCostMonthModel.findOne({ month }).lean();

/**
 * This month's costs. A new month has no row until the daily job has run in
 * it: until then the servers cost what they did last month, with the cost so
 * far counted for the new month. Null when last month has no row either.
 */
async function costsOfMonth(now: Date) {
	const row = await storedMonth(monthOf(now));
	if (row) {
		return row;
	}
	const { start } = monthRange(now);
	const last = await storedMonth(monthOf(new Date(start.getTime() - 1)));
	return last
		? {
				...last,
				actualCents: Math.round(last.forecastCents * monthGone(now)),
			}
		: null;
}

export async function getServerCosts(
	now = new Date()
): Promise<ServerCostsResponse> {
	const month = monthOf(now);
	const range = monthRange(now);
	const [row, buckets, book] = await Promise.all([
		costsOfMonth(now),
		paymentsBetween(range.start, range.next),
		loadRates(now),
	]);
	const raised = sumRaised(buckets, book);
	const costCents = row?.actualCents ?? 0;
	const forecastCents = Math.max(costCents, row?.forecastCents ?? 0);
	const { perServer, unmatched } = splitByServer(row?.machines ?? []);
	const raisedMajor = raised.cents / 100;
	return {
		...costProgress(raisedMajor, row ? forecastCents / 100 : null),
		bySource: raised.bySource,
		costCents,
		currency: "USD",
		forecastCents,
		month,
		otherCurrencies: raised.unconverted.map((u) => ({
			amount: u.amountCents / 100,
			amountCents: u.amountCents,
			currency: u.currency,
		})),
		raised: round2(raisedMajor),
		raisedCents: raised.cents,
		servers: await serverLines(perServer, countryByServer(row?.machines ?? [])),
		sharedCents: (row?.sharedCents ?? 0) + unmatched,
		updatedAt: row?.fetchedAt ? new Date(row.fetchedAt).toISOString() : null,
	};
}
