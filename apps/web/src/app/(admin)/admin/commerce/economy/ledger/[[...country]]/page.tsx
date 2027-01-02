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
import {
	LedgerCsvButton,
	LedgerCsvStatus,
} from "@/components/commerce/exchange/ledger-csv";
import { WalletLedger } from "@/components/commerce/exchange/wallet-ledger";

export const metadata: Metadata = { title: "Every player's entries" };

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
						Whole economy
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
			csv={{ button: <LedgerCsvButton />, status: <LedgerCsvStatus /> }}
			description={
				country
					? `Every change to the XP, credits, gems, lucky coins and reward tickets of players in ${country}, newest first. Open a player to see only theirs.`
					: "Every change to every player's XP, credits, gems, lucky coins and reward tickets, newest first. Open a player to see only theirs."
			}
			initial={{
				currency: one(query.currency),
				from: one(query.from),
				kind: one(query.kind),
				to: one(query.to),
			}}
			scope={{
				api: economyLedgerApi(country),
				empty: country
					? `Changes to the balances of players in ${country} are listed here as they happen.`
					: "Changes to every player's balances are listed here as they happen.",
				page,
			}}
			title={
				country ? `Entries of players in ${country}` : "Every player's entries"
			}
		>
			<WalletLedger />
		</HistoryView>
	);
}
