/// <reference types="bun" />

// Linking Discord starts on the checklist itself (#1525): a button, not a
// link to the settings.

import { describe, expect, test } from "bun:test";
import type { EligibilityCheck } from "@hype/contracts/staff-eligibility";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { CheckRow } from "./eligibility-checklist";

const row = (over: Partial<EligibilityCheck>) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<CheckRow
				check={{
					detail: "Staff talk on Discord.",
					have: 0,
					key: "discord",
					label: "Discord linked",
					met: false,
					need: 1,
					unit: "yes",
					...over,
				}}
			/>
		</QueryClientProvider>
	);

describe("CheckRow: Discord", () => {
	test("not linked: a button that links it there", () => {
		const out = row({});
		expect(out).toContain("<button");
		expect(out).toContain("Link Discord");
		expect(out).not.toContain("/settings");
	});

	test("linked: nothing to press", () => {
		expect(row({ have: 1, met: true })).not.toContain("<button");
	});
});
