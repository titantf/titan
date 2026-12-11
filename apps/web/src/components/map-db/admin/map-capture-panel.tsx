"use client";

import type { MapCaptureState } from "@hype/contracts/maps-admin";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { CameraIcon } from "lucide-react";

import { RelativeTime } from "@/components/site/relative-time";

import { Panel } from "./admin-bits";
import type { CaptureTone } from "./map-admin-status";
import { captureSummary } from "./map-admin-status";
import type { MapAdminActions } from "./use-map-admin";

const TONE: Record<CaptureTone, string> = {
	busy: "text-foreground",
	danger: "text-destructive",
	muted: "text-muted-foreground",
	ok: "text-success",
	warning: "text-warning",
};

/** What the capture rig did with this map, and a button to run it again. */
export function MapCapturePanel({
	capture,
	run,
}: {
	capture: MapCaptureState;
	run: MapAdminActions["capture"];
}) {
	const s = captureSummary(capture);
	const waiting = s.busy || run.isPending;
	return (
		<Panel id="map-db-capture" title="Capture">
			<div aria-live="polite" className="space-y-1" role="status">
				<p
					className={cn(
						"flex items-center gap-2 font-semibold text-sm",
						TONE[s.tone]
					)}
				>
					{s.busy ? <Spinner aria-hidden className="size-3.5" /> : null}
					{s.headline}
				</p>
				{capture.lastRunAt ? (
					<p className="text-muted-foreground text-xs">
						<RelativeTime
							date={capture.lastRunAt}
							prefix="Last run"
							withTitle
						/>
					</p>
				) : null}
			</div>
			<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
				{s.facts.map((f) => (
					<div className="contents" key={f.label}>
						<dt className="text-muted-foreground">{f.label}</dt>
						<dd className="tabular-nums">{f.value}</dd>
					</div>
				))}
			</dl>
			{capture.status === "failed" && capture.error ? (
				<p className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive text-sm">
					{capture.error}
				</p>
			) : null}
			{s.staleNote ? (
				<p className="rounded-lg bg-warning/12 px-3 py-2 text-sm">
					{s.staleNote}
				</p>
			) : null}
			<div className="flex flex-wrap items-center gap-3">
				<Button
					aria-busy={waiting || undefined}
					disabled={waiting}
					onClick={() => run.mutate()}
					size="sm"
					variant={
						s.staleNote || capture.status === "never" ? "default" : "outline"
					}
				>
					<CameraIcon /> {s.action}
				</Button>
				<p className="text-muted-foreground text-xs">
					Takes a few minutes. New shots land in the review strip.
				</p>
			</div>
		</Panel>
	);
}
