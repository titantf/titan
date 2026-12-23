import type { BanAppealResponse } from "@hype/contracts/ban-appeal";
import type { OwnStrikesResponse } from "@hype/contracts/strikes";
import { buttonVariants } from "@hype/ui/components/button";
import { GavelIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { OwnStrikesCard } from "@/components/bans/own-strikes";
import { BanAppealForm } from "@/components/core/ban-appeal-form";
import { BanAppealThreadView } from "@/components/core/ban-appeal-thread";
import { BanSignOut } from "@/components/core/ban-sign-out";
import { StatusScreen } from "@/components/core/status-screen";
import type { BanStatus } from "@/components/core/types";
import { ViewerDate } from "@/components/core/viewer-date";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { apiGetOrNull } from "@/lib/api";
import { BANNED_PATH, readBanToken } from "@/lib/ban-lockout";
import { getMe } from "@/lib/session";

const STEAM_ID64_RE = /^\d{17}$/;

export const metadata: Metadata = { title: "Banned" };

export default async function BannedPage({
	searchParams,
}: {
	searchParams: Promise<{ ban?: string; steamId?: string }>;
}) {
	const { ban: banToken, steamId } = await searchParams;
	const valid = steamId && STEAM_ID64_RE.test(steamId) ? steamId : undefined;
	// Ban token from the refused Steam sign-in (/login?error=banned_user&ban=…):
	// shows this player their own reason and their appeal.
	const { expired, token } = readBanToken(banToken);
	const me = await getMe();
	// The viewer's own appeal: the token's player, or the signed-in account.
	const own = Boolean(token || (me && !valid));
	// A session the ban locked out (#835) sees its own ban and appeals from it.
	const ownBan = Boolean(me?.ban) && !valid && !token;
	const [status, answer, strikes] = await Promise.all([
		apiGetOrNull<BanStatus>("/api/core/bans/status", {
			steamId: valid,
			token,
		}),
		own
			? apiGetOrNull<BanAppealResponse>("/api/core/bans/appeal", { token })
			: null,
		// The strikes behind a strike ban (#221), for the signed-in account only.
		ownBan ? apiGetOrNull<OwnStrikesResponse>("/api/me/strikes") : null,
	]);
	const thread = answer?.appeal ?? null;
	const conversation = thread ? (
		<BanAppealThreadView thread={thread} token={token} />
	) : null;
	const ban = status?.ban;
	if (!ban) {
		return (
			<NoBan expired={expired} otherPlayer={Boolean(valid)} signedIn={!!me}>
				{conversation}
			</NoBan>
		);
	}
	const canAppeal = Boolean(token) || ownBan;
	return (
		<StatusScreen
			content={
				canAppeal ? (
					<div className="scroll-mt-20 space-y-8" id="appeal">
						{conversation}
						{thread?.canReply ? null : <BanAppealForm token={token} />}
						<OwnStrikesCard strikes={strikes} />
					</div>
				) : null
			}
			description={
				<BanDetails ban={ban} canAppeal={canAppeal} locked={ownBan} />
			}
			icon={<GavelIcon />}
			title="You Are Banned From this Website"
		>
			{me ? <BanSignOut /> : null}
			{canAppeal || me ? null : <SteamSignInButton callbackURL={BANNED_PATH} />}
		</StatusScreen>
	);
}

/** The reason, the expiry and how to appeal. `locked` is the signed-in account's own ban. */
function BanDetails({
	ban,
	canAppeal,
	locked,
}: {
	ban: NonNullable<BanStatus["ban"]>;
	canAppeal: boolean;
	locked: boolean;
}) {
	return (
		<div className="space-y-2">
			<p>
				{ban.reason ?? "This account is banned from the website."}{" "}
				<span className="font-mono text-xs">(ID {ban.id})</span>
			</p>
			<p className="font-medium text-destructive">
				{ban.permanent || !ban.expiresAt ? (
					"Permanent Ban"
				) : (
					<>
						Expires <ViewerDate at={ban.expiresAt} format="time" />
					</>
				)}
			</p>
			{locked ? (
				<p>
					While the ban lasts, your account can't use titan.tf, the launcher or
					the API. You can still read the rules and appeal here.
				</p>
			) : null}
			<p>
				Only false bans can be appealed. See the{" "}
				<Link className="underline" href="/rules">
					rules
				</Link>
				.
			</p>
			{canAppeal ? null : (
				<p>
					To appeal, sign in with Steam: the refused sign-in brings you back
					here with an appeal form.
				</p>
			)}
		</div>
	);
}

/**
 * No ban to show: none in force, or the viewer has to sign in first (links in
 * emails open here without a session). An appeal from a ban that ended stays
 * readable.
 */
function NoBan({
	children,
	expired,
	otherPlayer,
	signedIn,
}: {
	children: ReactNode;
	expired: boolean;
	otherPlayer: boolean;
	signedIn: boolean;
}) {
	const linkExpired = expired && !signedIn;
	let description =
		"If your account was banned, sign-in is blocked. Sign in with Steam to see your ban's reason and expiry, your appeal and what staff answered.";
	if (otherPlayer) {
		description = "This account has no active ban.";
	} else if (signedIn) {
		description = "Your account has no active ban.";
	} else if (linkExpired) {
		description =
			"The link from a refused sign-in works for one hour. Sign in with Steam again to see your ban, your appeal and what staff answered.";
	}
	return (
		<StatusScreen
			content={
				children ? (
					<div className="scroll-mt-20" id="appeal">
						{children}
					</div>
				) : null
			}
			description={description}
			icon={<GavelIcon />}
			title={linkExpired ? "This link expired" : "No active ban"}
		>
			{signedIn || otherPlayer ? null : (
				<SteamSignInButton callbackURL={BANNED_PATH} />
			)}
			<Link
				className={buttonVariants({ size: "sm", variant: "outline" })}
				href="/"
			>
				Home
			</Link>
		</StatusScreen>
	);
}
