import { isSteamId64 } from "@hype/contracts/tf2-shared/steam-id64";
import { buttonVariants } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AnticheatPanel } from "@/components/admin/anticheat/anticheat-panel";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { steamAccountPath } from "@/config/player-pages";

export const metadata: Metadata = { title: "Steam account" };

/**
 * What is kept by Steam account, so staff can read it of somebody who never
 * signed in on titan.tf (#6454). Reached from the players list and from the
 * anti-cheat's message to staff.
 */
export default async function AdminSteamAccountPage({
	params,
}: {
	params: Promise<{ steamId: string }>;
}) {
	const { steamId } = await params;
	await requireAdminRole("mod", steamAccountPath(steamId));
	if (!isSteamId64(steamId)) {
		notFound();
	}
	return (
		<StaffPage
			description={`SteamID ${steamId}. It may have no titan.tf account.`}
			title="Steam account"
		>
			<Link
				className={buttonVariants({
					className: "-ml-2 w-fit",
					size: "sm",
					variant: "ghost",
				})}
				href="/admin/users"
			>
				<ArrowLeftIcon /> Players
			</Link>
			<AnticheatPanel player={{ steamId }} />
		</StaffPage>
	);
}
