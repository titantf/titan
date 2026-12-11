"use strict";
// Turbopack loader for BROWSER modules only, chained after varlock's own
// loader (see next.config.ts). Varlock prepends an init guard to every
// non-"use client" module, so each plain module that ends up in a client
// bundle (lib/format.ts, lib/api-client.ts, …) pulls varlock's server runtime
// — env loader, console redaction, dynamic-access hooks and a Buffer
// polyfill — into first-load JS. None of it does anything in a browser: no
// secret ever reaches the client and public values are inlined at build time
// by the same loader. Dropping the guard keeps that runtime out of the shell
// (webperf-fonts-and-env-runtime); server bundles keep it. Unit test:
// src/lib/varlock-browser-loader.test.ts.
const GUARD_RE =
	/if\(!globalThis\.__varlockBuildInit\)\{globalThis\.__varlockBuildInit=true;require\('varlock\/env'\)\.initVarlockEnv\(\);const __varlock\$pc=require\('varlock\/patch-console'\);__varlock\$pc\.patchGlobalConsole\(\);__varlock\$pc\.patchProcessStreams\?\.\(\);require\('@varlock\/nextjs-integration\/dynamic-access'\)\.initVarlockNextDynamicAccess\(\);\}/u;

// `import { ENV } from "@/env"` whose every `ENV.KEY` varlock already inlined
// (public build-time values): the import would still evaluate src/env.ts and
// with it varlock's runtime, for nothing.
const ENV_IMPORT_RE =
	/^import\s*\{\s*ENV\s*\}\s*from\s*["']@\/env["'];?[ \t]*$/mu;
const ENV_USE_RE = /\bENV\b/u;

function stripVarlockForBrowser(source) {
	let result = source.replace(GUARD_RE, "");
	if (ENV_IMPORT_RE.test(result)) {
		const withoutImport = result.replace(ENV_IMPORT_RE, "");
		if (
			!ENV_USE_RE.test(withoutImport.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gmu, ""))
		) {
			result = withoutImport;
		}
	}
	return result;
}

module.exports = function varlockBrowserLoader(source) {
	return stripVarlockForBrowser(source);
};
module.exports.stripVarlockForBrowser = stripVarlockForBrowser;
