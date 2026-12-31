import { afterEach, expect, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";

import { useHudSwitch } from "./use-hud-switch";

const said = spyOn(toast, "success");
const realWindow = Reflect.get(globalThis, "window");

afterEach(() => {
	said.mockRestore();
	if (realWindow === undefined) {
		Reflect.deleteProperty(globalThis, "window");
	} else {
		Reflect.set(globalThis, "window", realWindow);
	}
});

test("a HUD's row that is gone from the list still says what it turned off", async () => {
	const client = new QueryClient();
	const drawn: ReturnType<typeof useHudSwitch>[] = [];
	const Row = () => {
		drawn.push(useHudSwitch("My HUD"));
		return null;
	};
	// Drawn once and never mounted: nothing listens, as for a row that went.
	renderToStaticMarkup(
		createElement(QueryClientProvider, { client }, createElement(Row))
	);
	Reflect.set(globalThis, "window", {
		__TAURI_INTERNALS__: { invoke: () => Promise.resolve(["old_hud"]) },
	});
	await drawn[0]?.mutateAsync({ enabled: false, name: "my_hud" });
	expect(said).toHaveBeenCalledWith("My HUD is on. Turned off: old_hud.");
	client.clear();
});
