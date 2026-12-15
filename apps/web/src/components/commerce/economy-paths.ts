// Addresses of the staff economy ledger (whole world or one country), shared
// by the economy page (client) and the ledger page (server).
import type { Route } from "next";

/** The staff page listing every ledger entry of a place. */
export const economyLedgerHref = (country: string | null): Route =>
	(country
		? `/admin/commerce/economy/ledger/${encodeURIComponent(country)}`
		: "/admin/commerce/economy/ledger") as Route;

/** The API behind it; `/chart` after it gives the per-day chart. */
export const economyLedgerApi = (country: string | null): string =>
	country
		? `/api/admin/economy/countries/${encodeURIComponent(country)}/ledger`
		: "/api/admin/economy/ledger";
