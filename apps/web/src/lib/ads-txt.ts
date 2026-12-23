/**
 * /ads.txt (titantf/titan#953): the public list of who may sell ads on
 * titan.tf. The lines come from the ad network's dashboard through the
 * ADS_TXT setting; without any there is no such file.
 */
import { noStoreHeaders } from "./health";
import { containerEnv, type RuntimeEnv, readRuntimeEnv } from "./runtime-env";

/** A line break, or `\n` written out in a one-line setting. */
const LINE_BREAK = /\r?\n|\\n/;

/** The configured lines as the file's text, or null when there are none. */
export function adsTxt(
	env: RuntimeEnv = process.env,
	original: RuntimeEnv | undefined = env === process.env
		? containerEnv()
		: undefined
): string | null {
	const lines = readRuntimeEnv("ADS_TXT", env, original)
		.split(LINE_BREAK)
		.map((line) => line.trim())
		.filter(Boolean);
	return lines.length > 0 ? `${lines.join("\n")}\n` : null;
}

export function adsTxtResponse(text: string | null): Response {
	if (text === null) {
		return new Response("Not found", { headers: noStoreHeaders, status: 404 });
	}
	return new Response(text, {
		headers: {
			"cache-control": "public, max-age=3600",
			"content-type": "text/plain; charset=utf-8",
		},
	});
}
