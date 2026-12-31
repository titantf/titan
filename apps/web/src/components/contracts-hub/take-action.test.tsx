/// <reference types="bun" />

import { expect, test } from "bun:test";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { sampleHub } from "./sample-hub";
import { TakeAction } from "./take-action";

const [contract] = sampleHub(Date.UTC(2026, 10, 30), "busy").contracts;

const signedOut = (path: string, compact: boolean) =>
	contract
		? renderToStaticMarkup(
				<PathnameContext.Provider value={path}>
					<TakeAction
						compact={compact}
						contract={contract}
						full={null}
						onTake={() => Promise.resolve(null)}
						pending={false}
						signedIn={false}
						state="offered"
					/>
				</PathnameContext.Provider>
			)
		: "";

// /contracts opens Market for a new player, not the tab they were on.
test("a visitor who signs in to take a contract comes back to its tab", () => {
	for (const path of ["/contracts/elite", "/contracts/side"]) {
		const back = `callbackURL=${encodeURIComponent(path)}&amp;`;
		expect(signedOut(path, false)).toContain(back);
		expect(signedOut(path, true)).toContain(back);
	}
});
