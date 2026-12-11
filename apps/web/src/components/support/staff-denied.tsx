import { notFound, redirect } from "next/navigation";

/**
 * Denial for a staff API answer on an admin page, the same as every other
 * admin page (`requireAdminRole`): signed out → sign-in, too low a role → 404.
 */
export function StaffDenied({
	callbackURL = "/admin",
	status,
}: {
	callbackURL?: string;
	status: number;
}): never {
	if (status === 401) {
		redirect(`/login?callbackURL=${encodeURIComponent(callbackURL)}`);
	}
	notFound();
}
