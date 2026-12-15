// Player email pipeline: plugs the outbox into the enqueue contract
// (queue.ts). Called once at boot (index.ts) and by the test-send script.
import { emailSendingEnabled } from "./config";
import { enqueueEmail } from "./outbox";
import { registerEmailEnqueue } from "./queue";

export { dispatchEmails } from "./outbox";

/** Wire `queueEmail` to the outbox. Returns whether mail is configured. */
export function startEmailPipeline(): boolean {
	registerEmailEnqueue(enqueueEmail);
	return emailSendingEnabled();
}
