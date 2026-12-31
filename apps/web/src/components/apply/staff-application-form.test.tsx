/// <reference types="bun" />

// The submit button of an application was grey until every line was ticked,
// and nothing said why. Now it is always there to press and the form says
// what is missing; only a player who can't apply yet finds it grey.
import { describe, expect, test } from "bun:test";
import type { Eligibility } from "@hype/contracts/staff-eligibility";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { StaffApplicationForm } from "./staff-application-form";

const SELF_CHECKED = /<form[^>]* noValidate=""/i;
const GREY = / (?:aria-disabled="true"|disabled="")/;
const SUBMIT = /<button[^>]*type="submit"[^>]*>/;
const HINT = "Meet every requirement at the top to submit.";

const READY: Eligibility = {
	checks: [],
	eligible: true,
	known: { email: null, nickname: null, steamProfile: null },
	position: "card-designer",
	viewAs: null,
};

const html = (eligibility: Eligibility | null) =>
	renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={createQueryClient({ me: null })}>
				<StaffApplicationForm
					eligibility={eligibility}
					position="card-designer"
					preview={null}
					steamId={null}
					title="Card designer"
					userId="player"
				/>
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);

describe("the staff application form", () => {
	test("can be pressed with nothing ticked, and checks itself", () => {
		const page = html(READY);
		expect(page).toMatch(SELF_CHECKED);
		expect(page.match(SUBMIT)?.[0]).not.toMatch(GREY);
		expect(page).not.toContain(HINT);
	});

	test("stays closed for a player who can't apply yet, and says so", () => {
		const page = html({ ...READY, eligible: false });
		expect(page.match(SUBMIT)?.[0]).toMatch(GREY);
		expect(page).toContain(HINT);
	});
});
