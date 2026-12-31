"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLinkIcon } from "lucide-react";
import { useId, useState } from "react";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useInGame } from "@/hooks/use-in-game";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";

import { SettingChoice } from "./setting-choice";
import { isForeignTradeUrl, TRADE_URL_RE } from "./trade-url";
import { useSaveSettings } from "./use-settings";

const COVER = "••••••••";

/**
 * The Steam trade URL, on Settings > Privacy and in the Bank's notice (#1525).
 * `saved` is the URL the account has, or "" without one. In game the URL
 * needs the normal Steam sign-in (#1561), so there is a button instead. After
 * the first URL it asks once who may use it (#1738); `asks` is off where that
 * setting stands right below.
 */
export function SteamTradeUrlForm({
	asks = true,
	id,
	saved,
}: {
	asks?: boolean;
	/** The field's address on the page, where a link leads to it. */
	id?: string;
	saved: string;
}) {
	const t = useT();
	const ownId = useId();
	const fieldId = id ?? ownId;
	const queryClient = useQueryClient();
	const inGame = useInGame();
	// Null until the player types: the field then follows what is saved.
	const [draft, setDraft] = useState<string | null>(null);
	const tradeUrl = draft ?? saved;
	const [reveal, setReveal] = useState(false);
	const [asking, setAsking] = useState(false);
	const save = useSaveSettings("privacy");
	const steamId = useMe().data?.user?.steamId;
	const typed = tradeUrl.trim();
	const foreign = isForeignTradeUrl(typed, steamId);
	const valid = !foreign && (typed === "" || TRADE_URL_RE.test(typed));
	const token = saved.split("token=")[1] ?? "";
	// The token stays covered in the field too, until the URL is changed.
	const covered = !reveal && token !== "" && tradeUrl === saved;
	// The Bank opens its withdrawals at once.
	const refreshBank = () =>
		queryClient.invalidateQueries({ queryKey: ["commerce", "exchange"] });
	if (inGame) {
		return (
			<div className="flex items-center justify-between gap-2 py-3">
				<p className="font-medium text-sm">{t("Steam trade URL")}</p>
				<SteamSignInButton />
			</div>
		);
	}
	if (asking) {
		return (
			<div className="space-y-2 py-3">
				<p className="font-medium text-sm" role="status">
					{t("Steam trade URL saved")}
				</p>
				<SettingChoice name="tradeOffersSteam" />
				<Button
					onClick={() => {
						setAsking(false);
						refreshBank();
					}}
					size="sm"
				>
					{t("Done")}
				</Button>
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
						{ tradeUrl: typed },
						{
							// The question first: the Bank's notice goes with its refresh.
							onSuccess: () => {
								setDraft((now) => (now === tradeUrl ? null : now));
								if (asks && saved === "" && typed !== "") {
									setAsking(true);
								} else {
									refreshBank();
								}
							},
						}
					);
				}
			}}
		>
			<div className="flex items-center justify-between gap-2">
				<label className="font-medium text-sm" htmlFor={fieldId}>
					{t("Steam trade URL")}
				</label>
				<a
					className="relative inline-flex items-center gap-1 text-muted-foreground text-xs after:absolute after:-inset-3 hover:underline"
					href="https://steamcommunity.com/my/tradeoffers/privacy#trade_offer_access_url"
					rel="noopener noreferrer"
					target="_blank"
				>
					{t("Find my trade URL")} <ExternalLinkIcon className="size-3" />
				</a>
			</div>
			<div className="flex gap-2">
				<Input
					aria-invalid={!valid}
					id={fieldId}
					onChange={(e) => {
						const { value } = e.target;
						setDraft(covered ? value.replace(COVER, token) : value);
					}}
					placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…&token=…"
					value={covered ? saved.replace(token, COVER) : tradeUrl}
				/>
				<Button
					busy={save.isPending}
					disabled={!valid || typed === saved}
					type="submit"
				>
					{t("Save")}
				</Button>
			</div>
			<p className="text-muted-foreground text-xs">
				{valid ? (
					<>
						{t("Required to get items from the Bank.")}{" "}
						{token ? (
							<button
								className="underline"
								onClick={() => setReveal(!reveal)}
								type="button"
							>
								{t("token: {token}", { token: reveal ? token : COVER })}
							</button>
						) : null}
					</>
				) : (
					<span className="text-destructive">
						{foreign
							? t(
									"This is the trade URL of another Steam account. Save your own."
								)
							: t("Invalid Steam trade offer URL.")}
					</span>
				)}
			</p>
		</form>
	);
}
