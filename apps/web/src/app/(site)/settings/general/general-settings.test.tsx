/// <reference types="bun" />

// The settings the page read are in the server's HTML (#3115): a slow phone
// shows them before the scripts run.
import { describe, expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
	PathnameContext,
	SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import type { SettingsResponse } from "@/components/core/types";
import { createQueryClient } from "@/components/providers";

import { SAMPLE_SETTINGS } from "./general-sample";
import { GeneralSettings } from "./general-settings";

const AVATAR_ROW = /<div class="([^"]*)" id="setting-avatar"/;

const html = (initial?: SettingsResponse) =>
	renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<PathnameContext.Provider value="/settings/general">
				<SearchParamsContext.Provider value={new URLSearchParams()}>
					<QueryClientProvider client={createQueryClient({ me: null })}>
						<GeneralSettings initial={initial} />
					</QueryClientProvider>
				</SearchParamsContext.Provider>
			</PathnameContext.Provider>
		</AppRouterContext.Provider>
	);

describe("Settings > General", () => {
	test("the first HTML has the player's own settings", () => {
		const page = html(SAMPLE_SETTINGS);
		expect(page).toContain(SAMPLE_SETTINGS.general.bio);
		expect(page).toContain('id="birthday"');
		expect(page).not.toContain("Loading your settings");
	});

	test("the avatar keeps clear of the text above it when it wraps", () => {
		const found = html(SAMPLE_SETTINGS).match(AVATAR_ROW);
		const row = found?.[1]?.split(" ") ?? [];
		expect(row).toContain("max-sm:gap-6");
		expect(row).toContain("sm:gap-y-6");
		expect(row).not.toContain("sm:gap-y-2");
	});

	test("without them, it says they are loading", () => {
		expect(html()).toContain("Loading your settings");
	});
});
