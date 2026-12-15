import { headers } from "next/headers";
import type { ReactNode } from "react";

import { SiteSkullet } from "./skullet";

/**
 * Skullet's settings (components/site/skullet.tsx) for the two shells whose
 * pages draw skeletons: the site and the staff console. It is not in the
 * root providers: the sign-in, status, render and 404 pages draw none, and
 * there its engine was a fifth of the JS every route loads. The inline
 * script Skullet writes carries the request's CSP nonce (src/proxy.ts).
 */
export async function SkulletShell({ children }: { children: ReactNode }) {
	const nonce = (await headers()).get("x-nonce") ?? undefined;
	return <SiteSkullet nonce={nonce}>{children}</SiteSkullet>;
}
