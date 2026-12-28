import type {
	AppealedBan,
	BanAppealResponse,
} from "@hype/contracts/ban-appeal";
import type { OwnStrikesResponse } from "@hype/contracts/strikes";
import { buttonVariants } from "@hype/ui/components/button";
import { GavelIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { OwnStrikesCard } from "@/components/bans/own-strikes";
import type { BanStatus } from "@/components/core/types";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { apiGetOrNull } from "@/lib/api";
import { BANNED_PATH, readBanToken } from "@/lib/ban-lockout";
import { getMe } from "@/lib/session";

import { BanAppealForm } from "./ban-appeal-form";
import { OtherBanAppeals } from "./ban-appeal-status";
import { BanAppealThreadView } from "./ban-appeal-thread";
import { BanSignOut } from "./ban-sign-out";
import { noBanText } from "./no-ban-text";
import { StatusScreen } from "./status-screen";
import { ViewerDate } from "./viewer-date";

const STEAM_ID64_RE = /^\d{17}$/;

/**
 * The ban page: the viewer's ban, their appeal and the form for a new one.
 * `number` is one of their own appeals (/banned/N); without one the API
 * answers with the latest.
 */
export async function BannedScreen({
	ban: banToken,
	number,
	steamId,
}: {
	ban?: string;
	number?: number;
	steamId?: string;
}) {
	const valid = steamId && STEAM_ID64_RE.test(steamId) ? steamId : undefined;
	// Ban token from the refused Steam sign-in (/login?error=banned_user&ban=…):
	// shows this player their own reason and their appeal.
	const { expired, token } = readBanToken(banToken);
	const me = await getMe();
	const here = (number ? `${BANNED_PATH}/${number}` : BANNED_PATH) as Route;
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
			? apiGetOrNull<BanAppealResponse>("/api/core/bans/appeal", {
					number,
					token,
				})
			: null,
		// The strikes behind a strike ban (#221), for the signed-in account only.
		ownBan ? apiGetOrNull<OwnStrikesResponse>("/api/me/strikes") : null,
	]);
	const conversation = answer ? (
		<OwnAppeals answer={answer} strikes={strikes} token={token} />
	) : null;
	const ban = status?.ban;
	if (!ban) {
		// A ban on some game servers only: the website stays open.
		if (answer?.ban) {
			return (
				<StatusScreen
					content={conversation}
					description={<ServerBanDetails ban={answer.ban} />}
					icon={<GavelIcon />}
					title="You are banned from some game servers"
				/>
			);
		}
		return (
			<NoBan
				expired={expired}
				here={here}
				known={Boolean(token || me)}
				otherPlayer={Boolean(valid)}
				signedIn={!!me}
			>
				{conversation}
			</NoBan>
		);
	}
	const canAppeal = Boolean(token) || ownBan;
	return (
		<StatusScreen
			content={canAppeal ? conversation : null}
			description={
				<BanDetails ban={ban} canAppeal={canAppeal} locked={ownBan} />
			}
			icon={<GavelIcon />}
			title="You Are Banned From this Website"
		>
			{me ? <BanSignOut /> : null}
			{canAppeal || me ? null : <SteamSignInButton callbackURL={here} />}
		</StatusScreen>
	);
}

/** Their appeal, the form for a new one, their other appeals and strikes. */
function OwnAppeals({
	answer,
	strikes,
	token,
}: {
	answer: BanAppealResponse;
	strikes: OwnStrikesResponse | null;
	token?: string;
}) {
	return (
		<div className="scroll-mt-20 space-y-8" id="appeal">
			{answer.appeal ? (
				<BanAppealThreadView thread={answer.appeal} token={token} />
			) : null}
			{answer.canAppeal ? <BanAppealForm token={token} /> : null}
			<OtherBanAppeals appeals={answer.others} token={token} />
			<OwnStrikesCard strikes={strikes} />
		</div>
	);
}

function BanEnd({
	expiresAt,
	permanent,
}: {
	expiresAt?: string | null;
	permanent: boolean;
}) {
	return (
		<p className="font-medium text-destructive">
			{permanent || !expiresAt ? (
				"Permanent Ban"
			) : (
				<>
					Expires <ViewerDate at={expiresAt} format="time" />
				</>
			)}
		</p>
	);
}

/** A ban that only keeps the player off some game servers. */
function ServerBanDetails({ ban }: { ban: AppealedBan }) {
	return (
		<div className="space-y-2">
			<p>{ban.reason || "No reason was given."}</p>
			<BanEnd expiresAt={ban.expiresAt} permanent={ban.permanent} />
			<p>The website and our other servers stay open to you.</p>
		</div>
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
			<BanEnd expiresAt={ban.expiresAt} permanent={ban.permanent} />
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
	here,
	known,
	otherPlayer,
	signedIn,
}: {
	children: ReactNode;
	expired: boolean;
	/** Where the sign-in returns to. */
	here: Route;
	/** The API was asked about this viewer: they are signed in or have a link. */
	known: boolean;
	otherPlayer: boolean;
	signedIn: boolean;
}) {
	const { description, title } = noBanText({ expired, known, otherPlayer });
	return (
		<StatusScreen
			content={children}
			description={description}
			icon={<GavelIcon />}
			title={title}
		>
			{signedIn || otherPlayer ? null : (
				<SteamSignInButton callbackURL={here} />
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
