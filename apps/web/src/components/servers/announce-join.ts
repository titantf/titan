import { toast } from "@/lib/toast";

/** The "Joining.." toast every join shows as Steam opens (legacy swal). */
export const announceJoin = () =>
	toast.success("Joining..", {
		description: "You are now on the way to the server.",
	});
