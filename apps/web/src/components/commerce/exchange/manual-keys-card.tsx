"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { cn } from "@hype/ui/lib/utils";
import { KeyRoundIcon } from "lucide-react";

import { CopyButton } from "@/components/core/copy-button";
import { CardArt } from "@/components/site/card-art";
import { itemArt } from "@/components/tradebot/panel/view";
import { useMe } from "@/hooks/use-me";

import { KEY_PLANS } from "../plus-perks";

/** Titan+ for keys sent to the site's Steam trade link; staff credit it by hand. */
export function ManualKeysCard({ tradeUrl }: { tradeUrl: string }) {
	const { data: me } = useMe();
	const note = me ? `${me.user.steamId ?? ""} (${me.user.name})` : "";
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Titan+ for TF2 keys</CardTitle>
				<CardDescription>
					Send Mann Co. Supply Crate Keys through a Steam trade offer. Only TF2
					keys are accepted; your subscription is credited manually.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="grid gap-2 sm:grid-cols-3">
					{KEY_PLANS.map((p) => (
						<div
							className={cn(
								"group flex items-center gap-3 rounded-lg bg-tint p-3 sm:flex-col sm:items-start",
								p.note === "Most popular" && "bg-tint-strong"
							)}
							key={p.keys}
						>
							<CardArt size="sm" src={itemArt("keys", p.keys)} />
							<div>
								<p className="font-semibold text-lg">
									{p.months} month{p.months > 1 ? "s" : ""}
								</p>
								<p className="text-muted-foreground text-sm">
									{p.keys} key{p.keys > 1 ? "s" : ""}
								</p>
								{p.note ? (
									<p className="mt-1 text-muted-foreground text-xs">{p.note}</p>
								) : null}
							</div>
						</div>
					))}
				</div>
				{me ? (
					<div className="flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 font-mono text-xs">
						<span className="min-w-0 flex-1 truncate">{note}</span>
						<CopyButton
							label="Copy trade message"
							size="icon-xs"
							value={note}
						/>
					</div>
				) : null}
				<p className="text-muted-foreground text-xs">
					Put your SteamID64 and name in the trade offer message so we can
					credit your account.
				</p>
			</CardContent>
			<CardFooter>
				<Button
					nativeButton={false}
					render={
						<a href={tradeUrl} rel="noopener noreferrer" target="_blank" />
					}
				>
					<KeyRoundIcon />
					Send trade offer
				</Button>
			</CardFooter>
		</Card>
	);
}
