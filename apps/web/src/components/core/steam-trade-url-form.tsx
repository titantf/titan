"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon } from "lucide-react";
import { useState } from "react";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useInGame } from "@/hooks/use-in-game";

import { useSaveSettings } from "./use-settings";

const TRADE_URL_RE =
	/^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d{1,12}&token=[a-zA-Z0-9_-]{1,16}$/;

/**
 * The Steam trade URL, on Settings > Privacy and in the Bank's notice (#1525).
 * `saved` is the URL the account has, or "" without one. In game the URL
 * needs the normal Steam sign-in (#1561), so there is a button instead.
 */
export function SteamTradeUrlForm({ saved }: { saved: string }) {
	const queryClient = useQueryClient();
	const inGame = useInGame();
	const [tradeUrl, setTradeUrl] = useState(saved);
	const [reveal, setReveal] = useState(false);
	const save = useSaveSettings("privacy");
	const valid = tradeUrl === "" || TRADE_URL_RE.test(tradeUrl.trim());
	const token = saved.split("token=")[1] ?? "";
	if (inGame) {
		return (
			<div className="flex items-center justify-between gap-2 py-3">
				<p className="font-medium text-sm">Steam trade URL</p>
				<SteamSignInButton />
			</div>
		);
	}
	return (
		<form
			className="space-y-2 py-3"
			onSubmit={(e) => {
				e.preventDefault();
				if (valid) {
					save.mutate(
						{ tradeUrl: tradeUrl.trim() },
						{
							// The Bank opens its withdrawals at once.
							onSuccess: () => {
								queryClient.invalidateQueries({
									queryKey: ["commerce", "exchange"],
								});
							},
						}
					);
				}
			}}
		>
			<div className="flex items-center justify-between gap-2">
				<label className="font-medium text-sm" htmlFor="steam-trade-url">
					Steam trade URL
				</label>
				<a
					className="inline-flex items-center gap-1 text-muted-foreground text-xs hover:underline"
					href="https://steamcommunity.com/my/tradeoffers/privacy#trade_offer_access_url"
					rel="noopener noreferrer"
					target="_blank"
				>
					Find my trade URL <ExternalLinkIcon className="size-3" />
				</a>
			</div>
			<div className="flex gap-2">
				<Input
					aria-invalid={!valid}
					id="steam-trade-url"
					onChange={(e) => setTradeUrl(e.target.value)}
					placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…"
					value={tradeUrl}
				/>
				<Button
					disabled={!valid || tradeUrl === saved || save.isPending}
					type="submit"
				>
					Save
				</Button>
			</div>
			<p className="text-muted-foreground text-xs">
				{valid ? (
					<>
						Required to get items from the Bank.{" "}
						{token ? (
							<button
								className="font-mono underline"
								onClick={() => setReveal(!reveal)}
								type="button"
							>
								token: {reveal ? token : "••••••••"}
							</button>
						) : null}
					</>
				) : (
					<span className="text-destructive">
						Invalid Steam trade offer URL.
					</span>
				)}
			</p>
		</form>
	);
}
