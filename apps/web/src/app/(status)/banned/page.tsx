import type { Metadata } from "next";
import { BannedScreen } from "@/components/core/banned-screen";

export const metadata: Metadata = {
	description: "This account cannot use titan.tf right now, and why.",
	title: "Banned",
};

export default async function BannedPage({
	searchParams,
}: {
	searchParams: Promise<{ ban?: string; steamId?: string }>;
}) {
	const { ban, steamId } = await searchParams;
	return <BannedScreen ban={ban} steamId={steamId} />;
}
