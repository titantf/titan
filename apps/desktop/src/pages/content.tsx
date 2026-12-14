import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";
import { Skeleton } from "@hype/ui/components/skeleton";
import { DownloadIcon, RefreshCwIcon, WifiOffIcon } from "lucide-react";

import { TitanMark } from "../components/logo";
import { isPackRunning, PackRow } from "../components/pack-row";
import { PageBody } from "../components/page";
import { contentHeroCopy, NO_PACKS } from "../lib/empty-states";
import { formatBytes, formatNumber } from "../lib/format";
import {
	isActivePhase,
	keys,
	useCommand,
	useContent,
	useContentProgress,
} from "../lib/queries";
import { errorCode } from "../lib/tauri";
import type { ProgressEvent } from "../lib/types";

/** The three hero figures. */
function HeroFigures({ figures }: { figures: [string, string][] }) {
	return (
		<dl className="mt-7 flex flex-wrap gap-x-10 gap-y-4">
			{figures.map(([label, value]) => (
				<div className="flex flex-col-reverse" key={label}>
					<dt className="mt-1.5 text-[11px] font-semibold tracking-[0.08em] uppercase">
						{label}
					</dt>
					<dd className="ln-figure font-display text-[1.75rem] font-extrabold">
						{value}
					</dd>
				</div>
			))}
		</dl>
	);
}

export function ContentPage() {
	const content = useContent();
	const progress = useContentProgress();
	// BUSY: the pack was started elsewhere (auto-update, its own row) after
	// this list was computed; it is already being installed.
	const install = useCommand("install_content_pack", [keys.content], {
		quiet: (error) => errorCode(error) === "BUSY",
	});
	const { data } = content;
	const tf2Found = data?.tf2Found ?? false;
	const anyRunning =
		install.isPending ||
		(data?.packs.some((p) => isPackRunning(p, progress[p.key])) ?? false);
	const outdated =
		data?.packs.filter(
			(p) =>
				p.remote &&
				(p.status === "outdated" || p.status === "not_installed") &&
				!isPackRunning(p, progress[p.key])
		) ?? [];
	const installedSize =
		data?.packs.reduce((s, p) => s + (p.local?.size ?? 0), 0) ?? 0;

	const updateAll = async () => {
		for (const pack of outdated) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await install.mutateAsync({ key: pack.key }).catch(() => undefined);
		}
	};

	const freeSpace =
		typeof data?.freeSpace === "number" ? formatBytes(data.freeSpace) : "-";
	const active = Object.values(progress).filter(
		(event): event is ProgressEvent =>
			Boolean(event) && isActivePhase(event?.phase)
	);
	const bytesTotal = active.reduce((sum, e) => sum + e.bytesTotal, 0);
	const bytesDone = active.reduce((sum, e) => sum + e.bytesDone, 0);
	const updates = outdated.filter((p) => p.status === "outdated").length;

	const { blurb, headline } = contentHeroCopy({
		hasData: Boolean(data),
		offline: Boolean(data?.offlineReason),
		packs: data?.packs.length ?? 0,
		running: anyRunning,
		toGet: outdated.length,
		tf2Found,
		updates,
	});

	return (
		<PageBody className="space-y-4 pt-6">
			<section className="ln-hero rounded-3xl px-7 pt-6 pb-7">
				<TitanMark className="ln-hero-mark" />
				<h1 className="text-xs font-semibold tracking-[0.14em] uppercase">
					Downloads
				</h1>
				<p className="font-display mt-3 text-[2.75rem] leading-[0.95] font-extrabold tracking-tight uppercase">
					{headline}
				</p>
				<p className="mt-3 max-w-md text-[15px] leading-snug">{blurb}</p>
				{anyRunning && bytesTotal > 0 ? (
					<div className="mt-5 max-w-md space-y-1.5">
						<Progress
							aria-label="All downloads"
							value={(bytesDone / bytesTotal) * 100}
						/>
						<p className="font-mono text-xs font-semibold tabular-nums">
							{formatBytes(bytesDone)} of {formatBytes(bytesTotal)}
						</p>
					</div>
				) : null}
				<div className="mt-6 flex flex-wrap items-center gap-2">
					<Button
						className="bg-brand-foreground text-brand hover:bg-brand-foreground/90 h-10 rounded-full px-5"
						disabled={!tf2Found || outdated.length === 0 || anyRunning}
						onClick={updateAll}
					>
						<DownloadIcon data-icon="inline-start" />
						Install all ({outdated.length})
					</Button>
					<Button
						className="border-brand-foreground text-brand-foreground hover:bg-brand-foreground/10 h-10 rounded-full border-2 bg-transparent px-5"
						onClick={() => content.refetch()}
						variant="outline"
					>
						<RefreshCwIcon data-icon="inline-start" />
						Refresh
					</Button>
				</div>
				<HeroFigures
					figures={[
						["Packs", data ? formatNumber(data.packs.length) : "-"],
						["Installed", formatBytes(installedSize)],
						["Free space", freeSpace],
					]}
				/>
			</section>
			{data?.offlineReason ? (
				<Alert role="alert">
					<WifiOffIcon />
					<AlertTitle>Can't reach Titan</AlertTitle>
					<AlertDescription>{data.offlineReason}</AlertDescription>
				</Alert>
			) : null}
			{data && !data.tf2Found ? (
				<Alert role="alert" variant="destructive">
					<AlertTitle>TF2 not found</AlertTitle>
					<AlertDescription>
						Set your Team Fortress 2 folder in Settings to install content.
					</AlertDescription>
				</Alert>
			) : null}
			<h2 className="text-muted-foreground px-1 pt-2 text-xs font-semibold tracking-[0.14em] uppercase">
				Packs
			</h2>
			{/* Two columns of packs once the page is wide enough for both. */}
			<div className="grid items-start gap-3 @6xl:grid-cols-2">
				{content.isPending ? (
					<>
						<Skeleton className="h-28" />
						<Skeleton className="h-28" />
					</>
				) : (
					data?.packs.map((pack) => (
						<PackRow
							key={pack.key}
							pack={pack}
							progress={progress[pack.key]}
							tf2Found={tf2Found}
						/>
					))
				)}
			</div>
			{data && data.packs.length === 0 && !data.offlineReason ? (
				<p className="bg-card text-muted-foreground rounded-2xl py-10 text-center text-sm">
					{NO_PACKS}
				</p>
			) : null}
		</PageBody>
	);
}
