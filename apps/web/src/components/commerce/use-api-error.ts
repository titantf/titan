"use client";

import { ApiError } from "@/lib/api-client";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";

/** Toast an API error with the server's message (falls back to a generic one). */
export function toastError(error: unknown, fallback = "Something went wrong") {
	if (error instanceof ApiError) {
		if (error.status === 401) {
			toastSignedOut();
			return;
		}
		if (error.code === "INSUFFICIENT_FUNDS") {
			toast.error("You don't have enough balance for this.");
			return;
		}
		toast.error(error.message || fallback);
		return;
	}
	toast.error(fallback);
}
