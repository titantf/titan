import { buttonVariants } from "@hype/ui/components/button";
import { GavelIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BanAppealForm } from "@/components/core/ban-appeal-form";
import { StatusScreen } from "@/components/core/status-screen";
import type { BanStatus } from "@/components/core/types";
import { apiGetOrNull } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

const STEAM_ID64_RE = /^\d{17}$/u;
const BAN_TOKEN_RE = /^\d{17}\.\d{1,12}\.[A-Za-z0-9_-]{43}$/u;

export const metadata: Metadata = { title: "Banned" };

export default async function BannedPage({
	searchParams,
}: {
	searchParams: Promise<{ ban?: string; steamId?: string }>;
}) {
	const { ban: banToken, steamId } = await searchParams;
	const valid = steamId && STEAM_ID64_RE.test(steamId) ? steamId : undefined;
	// Ban token from the refused Steam sign-in (/login?error=banned_user&ban=…):
	// shows this player their own reason and lets them appeal.
	const token = banToken && BAN_TOKEN_RE.test(banToken) ? banToken : undefined;
	const status = await apiGetOrNull<BanStatus>("/api/core/bans/status", {
		steamId: valid,
		token,
	});
	const ban = status?.ban;
	if (!ban) {
		return (
			<StatusScreen
				description={
					valid
						? "This account has no active ban."
						: "If your account was banned, sign-in is blocked. Sign in with Steam to see your ban's reason and expiry and to appeal it."
				}
				icon={<GavelIcon />}
				title="No active ban"
			>
				<Link
					className={buttonVariants({ size: "sm", variant: "outline" })}
					href="/"
				>
					Home
				</Link>
			</StatusScreen>
		);
	}
	return (
		<StatusScreen
			description={
				<div className="space-y-2">
					<p>
						{ban.reason ?? "This account is banned from the website."}{" "}
						<span className="font-mono text-xs">(ID {ban.id})</span>
					</p>
					<p className="text-destructive font-medium">
						{ban.permanent || !ban.expiresAt
							? "Permanent Ban"
							: `Expires ${formatDateTime(ban.expiresAt)}`}
					</p>
					<p>
						Only false bans can be appealed. See the{" "}
						<Link className="underline" href="/rules">
							rules
						</Link>
						.
					</p>
					{token ? (
						<BanAppealForm appeal={status?.appeal ?? null} token={token} />
					) : (
						<p>
							To appeal, sign in with Steam: the refused sign-in brings you back
							here with an appeal form.
						</p>
					)}
				</div>
			}
			icon={<GavelIcon />}
			title="You Are Banned From this Website"
		/>
	);
}
