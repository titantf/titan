import type { Route } from "next";
import { redirect } from "next/navigation";

/** An old faction link opens the guild with the same tag. */
export default async function FactionPage({
	params,
}: {
	params: Promise<{ tag: string }>;
}) {
	const { tag } = await params;
	redirect(`/guilds/${encodeURIComponent(tag.toUpperCase())}` as Route);
}
