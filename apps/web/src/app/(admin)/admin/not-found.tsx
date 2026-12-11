import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";

import { StatusScreen } from "@/components/core/status-screen";

export default function AdminNotFound() {
	return (
		<StatusScreen code="404" title="Not Found">
			<Link className={buttonVariants({ size: "sm" })} href="/admin">
				Admin home
			</Link>
		</StatusScreen>
	);
}
