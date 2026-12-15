// The one switch of the age checks (lib/age-gate.ts). Import-free, so the
// test preload can reach it without loading the app.

let enforced = true;

/** Whether the age checks run: always, outside the test preload. */
export const ageChecksOn = (): boolean => enforced;

/**
 * Test-only: the preload (src/test-setup.ts) turns the age checks off so the
 * suites that sign users in without an answer keep testing their own routes;
 * the age suites turn them back on. Production never calls this.
 */
export function setAgeChecksForTests(on: boolean): void {
	enforced = on;
}
