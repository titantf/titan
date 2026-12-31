// A run that the server did not answer for waits in the browser. The browser
// says nothing when only the server was away, so the next run that is saved is
// the sign that the waiting ones can go out too.

/**
 * Sends a finished run. Once the server has it, `sendLeft` sends the runs that
 * still wait in this browser.
 */
export async function sendWithLeft<S extends { kind: string }>(
	send: () => Promise<S>,
	sendLeft: () => void
): Promise<S> {
	const sent = await send();
	if (sent.kind === "saved" || sent.kind === "stored") {
		sendLeft();
	}
	return sent;
}
