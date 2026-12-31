/// <reference types="bun" />

// The report forms say what is missing under the field, as every other form
// does, not in a bubble of the browser that goes away.
import { expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { BugReportForm, PlayerReportForm } from "./report-forms";

const SELF_CHECKED = /<form[^>]* noValidate=""/i;

const html = (form: ReactNode) =>
	renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={createQueryClient({ me: null })}>
				{form}
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);

test.each([
	["player", <PlayerReportForm key="player" userId="player" />, 4],
	["bug", <BugReportForm key="bug" userId="player" />, 2],
] as const)("the %s report checks its own fields", (_, form, fields) => {
	const page = html(form);
	expect(page).toMatch(SELF_CHECKED);
	expect(page.match(/ required=""/g)).toHaveLength(fields);
	expect(page).not.toContain('aria-invalid="');
});
