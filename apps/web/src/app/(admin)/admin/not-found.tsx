import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { StatusScreen } from "@/components/core/status-screen";

export const metadata: Metadata = { title: "Page not found" };

export default function AdminNotFound() {
	return (
		<StatusScreen code="404" title="Page not found">
			<Link className={buttonVariants({ size: "sm" })} href="/admin">
				Admin home
			</Link>
		</StatusScreen>
	);
}
