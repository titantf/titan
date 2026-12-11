"use client";

import { Button } from "@hype/ui/components/button";
import { Card, CardContent } from "@hype/ui/components/card";
import {
	DollarSignIcon,
	DownloadIcon,
	HeartIcon,
	MessageSquareIcon,
} from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";

import {
	preloadChunk,
	useLazyDialogState,
	useLazyDialogTrigger,
} from "@/components/core/lazy-dialog";

import { formatMoney, formatNumber } from "@/lib/format";

import type { CostsResponse } from "./types";

const loadCosts = () => import("./operating-costs");

/* The cost tables open in a dialog: a chunk of its own, loaded on first open. */
const OperatingCostsView = dynamic(
	() => loadCosts().then((m) => m.OperatingCostsView),
	{ ssr: false }
);

/** The Operating costs button and, once opened, its dialog. */
function OperatingCostsDialog() {
	const { isOpen, mounted, setOpen } = useLazyDialogState();
	const opener = useLazyDialogTrigger({
		children: (
			<>
				<DollarSignIcon />
				Operating costs
			</>
		),
		isOpen,
		onOpen: () => setOpen(true),
		preload: preloadChunk(loadCosts),
		trigger: <Button size="sm" variant="outline" />,
	});
	return (
		<>
			{opener.node}
			{mounted ? (
				<OperatingCostsView
					finalFocus={opener.ref}
					onOpenChange={setOpen}
					open={isOpen}
				/>
			) : null}
		</>
	);
}

/** Monthly costs progress + quick links (legacy servers.php top card). */
export function CostsCard({ costs }: { costs: CostsResponse | null }) {
	const percent = costs?.percent ?? 0;
	const others = costs?.otherCurrencies ?? [];
	const currency = costs?.currency ?? "SGD";
	return (
		<Card className="py-4">
			<CardContent className="space-y-3 px-4">
				<div className="flex items-baseline justify-between gap-3 text-sm">
					<span className="font-medium">Monthly costs</span>
					<span className="text-muted-foreground text-xs tabular-nums">
						{costs?.available === false
							? "Unavailable"
							: `${formatMoney(costs?.raised ?? 0, currency, { decimals: 0 })} / ${formatMoney(costs?.goal ?? 200, currency, { decimals: 0 })} · ${formatNumber(Math.max(0, Math.round(percent)))}%`}
					</span>
				</div>
				{others.length > 0 ? (
					<p className="text-muted-foreground text-xs">
						Also raised this month:{" "}
						{others.map((o) => formatMoney(o.amount, o.currency)).join(", ")}
					</p>
				) : null}
				<div className="bg-muted h-2 overflow-hidden rounded-full">
					<div
						className="bg-foreground h-full rounded-full"
						style={{ width: `${costs?.width ?? 5}%` }}
					/>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button
						nativeButton={false}
						render={<Link href={"/downloads" as Route} />}
						size="sm"
						variant="outline"
					>
						<DownloadIcon />
						Download DLC for faster joins
					</Button>
					<Button
						nativeButton={false}
						render={<Link href="/chat" />}
						size="sm"
						variant="outline"
					>
						<MessageSquareIcon />
						Chat with in-game players
					</Button>
					<OperatingCostsDialog />
					<Button
						nativeButton={false}
						render={<Link href="/plus" />}
						size="sm"
						variant="outline"
					>
						<HeartIcon />
						Contribute to server costs
					</Button>
				</div>
			</CardContent>
		</Card>
	);
}
