import { RELEASES_URL } from "@hype/contracts/release-notes";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";

import { useShownZone } from "@/hooks/use-viewer-zone";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatWithUtc } from "@/lib/utc";

const SHA_RE = /^[0-9a-f]{40}$/;
const SOURCE_RE = /^[\w.-]+\/[\w.-]+$/;
const LINK =
	"rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/** The part of GET /api/version (apps/server site-version.ts) shown here. */
interface SiteBuild {
	components: {
		web: {
			build: number | null;
			builtAt: string | null;
			commit: string | null;
		};
	};
	source: string | null;
}

/**
 * The latest titan release on GitHub, linked to its page: the build the game
 * servers run too (titantf/titan#1072). Read when the menu opens, so a new
 * release shows without a site deploy; no answer leaves the line without it.
 */
function ReleaseVersion() {
	const t = useT();
	const { data } = useQuery({
		queryFn: () =>
			api.get<{ buildName: string; version: string }>("/api/servers/version"),
		queryKey: ["servers", "version"],
		staleTime: 5 * 60_000,
	});
	if (!data?.buildName) {
		return null;
	}
	return (
		<>
			<a
				className={LINK}
				href={`${RELEASES_URL}/tag/${encodeURIComponent(data.buildName)}`}
				rel="noopener"
				target="_blank"
			>
				{t("Version {version}", { version: data.version })}
			</a>
			{" · "}
		</>
	);
}

/**
 * "Version 3.2.0.410 · Build 357e37d · Built 13 Dec 2026, 09:40 (01:40 UTC)":
 * the short commit (as GET /api/version and /version.json give it) links to the
 * commit on GitHub, the time is the viewer's with UTC beside it (#1713; UTC alone
 * on the server and while hydrating). Shown at the foot of the account menu
 * (menu-fine-print.tsx). Asked when the menu opens: as values in the code, the
 * commit and the time emptied the build cache of every release (#991). Dev and CI
 * have no commit and show nothing.
 */
export function BuildStamp({ className }: { className?: string }) {
	const t = useT();
	const zone = useShownZone();
	const { data, isPending } = useQuery({
		queryFn: () => api.get<SiteBuild>("/api/version"),
		queryKey: ["site", "version"],
		staleTime: 5 * 60_000,
	});
	if (isPending) {
		// Keeps the line's height, so the menu does not grow when it arrives.
		return <span className={cn("font-mono", className)}>{"\u00a0"}</span>;
	}
	const sha = data?.components.web.commit ?? "";
	if (!(data && SHA_RE.test(sha))) {
		return null;
	}
	const { build, builtAt } = data.components.web;
	const source = data.source ?? "";
	const short = sha.slice(0, 7);
	const count = build === null ? "" : ` (build ${build})`;
	const built = builtAt ? formatWithUtc(builtAt, zone) : null;
	const commit = SOURCE_RE.test(source) ? (
		<a
			className={LINK}
			href={`https://github.com/${source}/commit/${sha}`}
			rel="noopener"
			target="_blank"
			title={`Commit ${sha}${count}`}
		>
			{t("Build {short}", { short })}
		</a>
	) : (
		<span title={`Commit ${sha}${count}`}>{t("Build {short}", { short })}</span>
	);
	return (
		<span
			className={cn("font-mono tabular-nums", className)}
			data-build-stamp=""
		>
			<ReleaseVersion />
			{commit}
			{builtAt && built ? (
				<>
					{` · ${t("Built")} `}
					<time dateTime={builtAt}>{built}</time>
				</>
			) : null}
		</span>
	);
}
