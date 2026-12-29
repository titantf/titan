import { attemptFinished } from "@hype/contracts/http-client";

/**
 * Claims the remembered invite code; true when the referral was recorded.
 * The code is forgotten once the API gave its answer, yes or no. After a lost
 * connection or a server error it stays, for the next page load to try again.
 */
export async function claimRemembered(
	send: () => Promise<unknown>,
	forget: () => void
): Promise<boolean> {
	try {
		await send();
	} catch (error) {
		if (attemptFinished(error)) {
			forget();
		}
		return false;
	}
	forget();
	return true;
}
