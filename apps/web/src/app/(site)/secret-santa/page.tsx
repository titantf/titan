import type { SantaState } from "@hype/contracts/secret-santa";
import type { Metadata } from "next";

import { SantaPage } from "@/components/secret-santa/santa-page";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"A gift exchange between Titan players: sign up, get matched in secret, wrap a gift from your inventory, open yours on 25 December.",
	title: "Secret Santa",
};

const THREAD_ID_RE = /^[a-f0-9]{24}$/iu;

/**
 * /secret-santa: one page that changes with the stage of the event. The
 * state is public (a signed-out visitor sees the event and a sign-in button)
 * and is fetched here so the first HTML already shows the right stage.
 * `?thread=<id>` is the staff link of a chat report ticket.
 */
export default async function SecretSantaPage({
	searchParams,
}: {
	searchParams: Promise<{ thread?: string | string[] }>;
}) {
	const { thread } = await searchParams;
	const threadId =
		typeof thread === "string" && THREAD_ID_RE.test(thread) ? thread : null;
	let initial: SantaState | null = null;
	try {
		initial = await apiGet<SantaState>("/api/secret-santa/state");
	} catch {
		// The client view loads it again and shows the error with a retry.
	}
	return <SantaPage initial={initial} staffThreadId={threadId} />;
}
