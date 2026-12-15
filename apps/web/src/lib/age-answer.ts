// The player's answer to the 16+ confirmation or the 18+ gate
// (`POST /api/core/age`, apps/server routes/core/age.ts). Answers are final:
// the server refuses a change with 409 AGE_ANSWER_FINAL.
import type { AgeAnswer, AgeStatus } from "@hype/contracts/age";

import { api } from "@/lib/api-client";

export interface AgeAnswerResult {
	age: AgeStatus;
	/** True after "under 16": every session of the account was ended. */
	signedOut: boolean;
}

export const sendAgeAnswer = (answer: AgeAnswer) =>
	api.post<AgeAnswerResult>("/api/core/age", { answer });
