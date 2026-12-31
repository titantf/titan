// Runs in the browser before any app code (Next.js instrumentation-client).
//
// zod 4 compiles object parsers with `new Function` and, to learn whether it
// may, probes `Function("")` when the first object schema is built. The site's
// Content-Security-Policy has no 'unsafe-eval', so the browser refuses that
// probe and files a "script-src eval" policy report even though zod catches
// the error (seen live on /arcade/climb, where @hype/tf-stage builds its map
// and clip schemas). `jitless` makes zod parse without generated code and skip
// the probe. zod reads the flag when a schema is built, so it is set here,
// before any module that defines one runs.
//
// zod keeps that config on `globalThis.__zod_globalConfig` and adopts an
// object already there (zod/v4/core core.js), so the flag is set without
// importing zod: `config` from "zod/v4/core" put zod's core (about 4.7 KB
// gzip) in the first load of every route, most of which never parse with zod.
// instrumentation-client.test.ts proves zod still reads the flag.

// First: the code after it calls what it adds.
import "@/lib/old-browser";

import { startBackFirst } from "@/lib/back-first";
import { keepNextHistory } from "@/lib/next-history";

type ZodGlobal = typeof globalThis & {
	__zod_globalConfig?: Record<string, unknown>;
};

const zodGlobal = globalThis as ZodGlobal;
// Mutate, never replace: a zod copy that is already loaded holds this object.
zodGlobal.__zod_globalConfig ??= {};
zodGlobal.__zod_globalConfig.jitless = true;

// Before any page can rewrite its address, so Back always finds its way.
if (typeof window !== "undefined") {
	keepNextHistory(window.history);
	// Before the router listens, so a page can ask about its draft first (#5292).
	startBackFirst(window);
	// Low performance mode's "Auto": a weak device needs it before React's work,
	// not after it (#5179). Without its code the page is the full one.
	import("@/lib/lite-watch")
		.then(({ startLiteWatch }) => startLiteWatch())
		.catch(() => undefined);
}

/**
 * Next.js calls this at the start of every page change of its router: a link,
 * `router.push` and `replace`, Back and Forward. It tells the page at once, so
 * that a tap shows before the next page is there (components/site/
 * navigation-watch.tsx, #4584). An event and no import: this file is in the
 * first load of every route.
 */
export function onRouterTransitionStart(
	url: string,
	type: "push" | "replace" | "traverse"
) {
	window.dispatchEvent(
		new CustomEvent("titan:navigate", { detail: { type, url } })
	);
}
