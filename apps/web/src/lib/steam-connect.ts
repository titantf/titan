/** `<name>.titan.tf[:port]`: a name, which Steam itself can't join. */
const SITE_NAME = /^(?:[a-z\d-]+\.)+titan\.tf(?::\d{1,5})?$/iu;

/**
 * The link that joins a server in TF2. Steam does nothing with a DNS name in
 * `steam://connect/` (#1457), so a titan.tf name goes through the API, which
 * sends the browser on with the numeric address
 * (`apps/server/src/routes/servers/public.ts`).
 */
export const steamConnectUrl = (address: string) =>
	SITE_NAME.test(address)
		? `/api/servers/join?address=${encodeURIComponent(address)}`
		: `steam://connect/${address}`;
