import { cn } from "@hype/ui/lib/utils";
import { PlusSupportLine } from "./plus-support-line";

const SHA_RE = /^[0-9a-f]{40}$/;
const SOURCE_RE = /^[\w.-]+\/[\w.-]+$/;

/**
 * The build this site runs, stamped by the image build (apps/web/Dockerfile,
 * scripts/build-info). Next inlines `process.env.NEXT_PUBLIC_*`, so the values
 * are fixed in the bundle; dev and CI have none and show nothing.
 */
const BUILD = {
	commit: process.env.NEXT_PUBLIC_BUILD_COMMIT ?? "",
	number: process.env.NEXT_PUBLIC_BUILD_NUMBER ?? "",
	source: process.env.NEXT_PUBLIC_BUILD_SOURCE ?? "",
	time: process.env.NEXT_PUBLIC_BUILD_TIME ?? "",
	version: process.env.NEXT_PUBLIC_BUILD_VERSION ?? "",
};

/**
 * "2026-12-13 01:40 UTC": the same text on the server and in every browser
 * (no time zone or locale), so the footer never differs after hydration.
 */
function buildTime(iso: string): string | null {
	const time = Date.parse(iso);
	if (Number.isNaN(time)) {
		return null;
	}
	const text = new Date(time).toISOString();
	return `${text.slice(0, 10)} ${text.slice(11, 16)} UTC`;
}

/**
 * "Version 0.1.0 · Build 357e37d · Built 2026-12-13 01:40 UTC": the short
 * commit (as GET /api/version and /version.json give it) links to the commit
 * on GitHub.
 */
export function BuildStamp({ className }: { className?: string }) {
	if (!SHA_RE.test(BUILD.commit)) {
		return null;
	}
	const short = BUILD.commit.slice(0, 7);
	const count = BUILD.number ? ` (build ${BUILD.number})` : "";
	const built = buildTime(BUILD.time);
	const commit = SOURCE_RE.test(BUILD.source) ? (
		<a
			className="rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
			href={`https://github.com/${BUILD.source}/commit/${BUILD.commit}`}
			rel="noopener"
			target="_blank"
			title={`Commit ${BUILD.commit}${count}`}
		>
			Build {short}
		</a>
	) : (
		<span title={`Commit ${BUILD.commit}${count}`}>Build {short}</span>
	);
	return (
		<span
			className={cn("font-mono tabular-nums", className)}
			data-build-stamp=""
		>
			{BUILD.version ? `Version ${BUILD.version} · ` : null}
			{commit}
			{built ? (
				<>
					{" · Built "}
					<time dateTime={BUILD.time}>{built}</time>
				</>
			) : null}
		</span>
	);
}

/**
 * The build line alone, at the end of the pages that have no site footer (app
 * and admin pages). Hidden where the site footer already shows it, and on
 * pages that fill the screen (`data-shell-full`).
 */
export function BuildFooter({ className }: { className?: string }) {
	return (
		<footer
			className={cn(
				"px-4 pt-10 pb-6 text-muted-foreground text-xs",
				"group-has-[[data-shell-full]]/shell:hidden group-has-[[data-site-footer]]/shell:hidden",
				// Keep the line clear of the announcement pill floating above the phone nav.
				"max-md:group-has-[[data-announcement-float]]/shell:pb-20",
				className
			)}
		>
			<PlusSupportLine className="mb-1.5" />
			{SHA_RE.test(BUILD.commit) ? <BuildStamp /> : null}
		</footer>
	);
}
