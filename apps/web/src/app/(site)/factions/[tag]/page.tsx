import type { Route } from "next";
import { permanentRedirect } from "next/navigation";

/** An old faction link opens the guild with the same tag. */
export default async function FactionPage({
	params,
}: {
	params: Promise<{ tag: string }>;
}) {
	const { tag } = await params;
	permanentRedirect(
		`/guilds/${encodeURIComponent(tag.toUpperCase())}` as Route
	);
}
