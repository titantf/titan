import { Button } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAdminRole } from "@/components/admin/require-role";
import {
	economyLedgerApi,
	economyLedgerHref,
} from "@/components/commerce/economy-paths";
import { HistoryView } from "@/components/commerce/exchange/history-view";

export const metadata: Metadata = { title: "Economy ledger" };

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) =>
	typeof value === "string" ? value : undefined;

/** Same limit as the API's country name. */
const COUNTRY_MAX = 80;

/** The country in the address, or null for the whole world. */
function countryOf(segments: string[] | undefined): string | null {
	if (!segments || segments.length === 0) {
		return null;
	}
	if (segments.length > 1) {
		notFound();
	}
	let name = segments[0] ?? "";
	try {
		name = decodeURIComponent(name).trim();
	} catch {
		notFound();
	}
	if (!name || name.length > COUNTRY_MAX) {
		notFound();
	}
	return name;
}

/**
 * /admin/commerce/economy/ledger[/country]?currency&kind&from&to: every
 * player's ledger entries in one list, newest first, each with its player.
 */
export default async function AdminEconomyLedgerPage({
	params,
	searchParams,
}: {
	params: Promise<{ country?: string[] }>;
	searchParams: Promise<Params>;
}) {
	const country = countryOf((await params).country);
	const page = economyLedgerHref(country);
	await requireAdminRole("admin", page);
	const query = await searchParams;
	const dashboard = country
		? `/admin/commerce/economy?country=${encodeURIComponent(country)}`
		: "/admin/commerce/economy";
	return (
		<HistoryView
			actions={
				<>
					<Button
						nativeButton={false}
						render={<Link href={dashboard as typeof page} />}
						variant="outline"
					>
						Economy
					</Button>
					{country ? (
						<Button
							nativeButton={false}
							render={<Link href={economyLedgerHref(null)} />}
							variant="outline"
						>
							Whole world
						</Button>
					) : null}
				</>
			}
			className="max-w-7xl"
			description={
				country
					? `Every change to the XP, credits, gems, lucky coins and daily tokens of players in ${country}, newest first. Open a player to see only theirs.`
					: "Every change to every player's XP, credits, gems, lucky coins and daily tokens, newest first. Open a player to see only theirs."
			}
			initial={{
				currency: one(query.currency),
				from: one(query.from),
				kind: one(query.kind),
				to: one(query.to),
			}}
			scope={{
				api: economyLedgerApi(country),
				csvName: country ?? "economy",
				empty: country
					? `Changes to the balances of players in ${country} are listed here as they happen.`
					: "Changes to every player's balances are listed here as they happen.",
				page,
			}}
			title={country ? `Ledger: ${country}` : "Ledger: everyone"}
		/>
	);
}
