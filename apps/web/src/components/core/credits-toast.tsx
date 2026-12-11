import { CreditsIcon } from "@/components/core/currency-icon";

/**
 * The toast badge for a toast about credits: the gold coin in place of the
 * type's tick or dot, in the same round badge the Toaster gives its own
 * icons (packages/ui sonner.tsx). Pass as `{ icon: creditsToastIcon }`.
 */
export const creditsToastIcon = (
	<span className="cn-toast-badge">
		<CreditsIcon className="size-5 scale-100" />
	</span>
);
