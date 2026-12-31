/// <reference types="bun" />

// A deletion that is due but cannot run is put off by a day, every day. The
// page says what holds it, not only a date that keeps moving.
import { describe, expect, test } from "bun:test";
import {
	type AccountDataStatus,
	BLOCKER_TEXT,
} from "@hype/contracts/account-data";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { DataSettings } from "./data-settings";

const HELD = "Your account is not deleted while this is open:";
const LISTINGS = BLOCKER_TEXT["market-listings"];

const html = (change: Partial<AccountDataStatus>) => {
	const client = new QueryClient();
	client.setQueryData<AccountDataStatus>(["core", "account-data"], {
		blockers: [{ code: "market-listings", count: 1 }],
		freshSignIn: true,
		keepYears: 5,
		pending: null,
		waitDays: 14,
		...change,
	});
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<DataSettings />
		</QueryClientProvider>
	);
};

const pending = (started: boolean) => ({
	id: "deletion",
	requestedAt: "2026-12-01T12:00:00.000Z",
	runAfter: "2026-12-15T12:00:00.000Z",
	started,
});

describe("Settings > Your data", () => {
	test("a scheduled deletion says what holds it", () => {
		const page = html({ pending: pending(false) });
		expect(page).toContain(HELD);
		expect(page).toContain(LISTINGS);
	});

	test("one that nothing holds, or that began, does not", () => {
		expect(html({ blockers: [], pending: pending(false) })).not.toContain(HELD);
		expect(html({ pending: pending(true) })).not.toContain(HELD);
	});

	test("without one, the same list says what to settle first", () => {
		const page = html({});
		expect(page).toContain("Before you can delete your account:");
		expect(page).toContain(LISTINGS);
	});

	test("the download is promised for as long as the sign-in allows it", () => {
		expect(html({})).toContain("until 10 minutes after you signed in");
	});
});
