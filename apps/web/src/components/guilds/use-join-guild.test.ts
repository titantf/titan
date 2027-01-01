/// <reference types="bun" />
// An invite that was withdrawn while its Accept button was on the screen: the
// server files a join request then, and the player must read that, not that
// they are in the guild.
import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { toast } from "@/lib/toast";

import { useJoinGuild } from "./use-join-guild";

const realFetch = globalThis.fetch;
const said = spyOn(toast, "success");
const ROUTER = { refresh: () => undefined } as unknown as AppRouterInstance;
/** A guild's join route, not the one of an invite link. */
const JOIN_CALL =
	/api\s*\.post(?:<\w+>)?\(\s*`(?!\/api\/guilds\/invite-links)[^`]*\/join`/;

afterEach(() => {
	globalThis.fetch = realFetch;
	said.mockClear();
});

afterAll(() => {
	said.mockRestore();
});

/** Presses Join while the server answers with `status`. */
async function press(status: "joined" | "requested") {
	globalThis.fetch = (() =>
		Promise.resolve(Response.json({ status }))) as unknown as typeof fetch;
	let joined = 0;
	const got: ReturnType<typeof useJoinGuild>[] = [];
	const Page = () => {
		got.push(
			useJoinGuild("OURS", () => {
				joined += 1;
			})
		);
		return null;
	};
	renderToStaticMarkup(
		createElement(
			AppRouterContext.Provider,
			{ value: ROUTER },
			createElement(
				QueryClientProvider,
				{ client: new QueryClient() },
				createElement(Page)
			)
		)
	);
	await got[0]?.mutateAsync();
	return joined;
}

describe("joining a guild", () => {
	test("says what the server did", async () => {
		expect(await press("joined")).toBe(1);
		expect(said).toHaveBeenLastCalledWith("Welcome to [OURS].");
		expect(await press("requested")).toBe(0);
		expect(said).toHaveBeenLastCalledWith(
			"Request sent. An Officer will answer it."
		);
	});

	test("every Accept and Join button goes through it", () => {
		const callers = readdirSync(import.meta.dir).filter(
			(name) =>
				!name.includes(".test.") &&
				JOIN_CALL.test(readFileSync(join(import.meta.dir, name), "utf8"))
		);
		expect(callers).toEqual(["use-join-guild.ts"]);
	});
});
