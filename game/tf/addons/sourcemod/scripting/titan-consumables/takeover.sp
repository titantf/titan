// titan-consumables: "the latest use takes over" claims, shared by the Encore
// Ticket (#928, encore.sp) and the Map Ballot (#1048, ballot.sp). One claim of
// each kind counts on a server; a newer use takes it over and the older ticket
// stays spent (no refund). Claims are kept newest last, so when the holder of
// a present-only claim (Encore) leaves, the newest earlier claimer still on the
// server holds it again. A short server cooldown keeps takeovers from bouncing.

#define TAKEOVER_ENCORE 0
#define TAKEOVER_BALLOT 1
#define TAKEOVER_KINDS 2
#define TAKEOVER_MAX_CLAIMS 32
#define TAKEOVER_COOLDOWN 30.0

enum struct TakeoverClaim
{
	int userid;
	char steamId[32];
	char name[MAX_NAME_LENGTH];
	char value[PLATFORM_MAX_PATH]; // the Map Ballot's map; empty for the Encore Ticket
}

static ArrayList s_hClaims[TAKEOVER_KINDS];
static float s_fLastClaim[TAKEOVER_KINDS];

void Takeover_Init()
{
	for (int kind = 0; kind < TAKEOVER_KINDS; kind++)
	{
		s_hClaims[kind] = new ArrayList(sizeof(TakeoverClaim));
		s_fLastClaim[kind] = 0.0;
	}
}

void Takeover_Clear(int kind)
{
	s_hClaims[kind].Clear();
}

/**
 * The claim that counts now: the newest one, or with `presentOnly` the newest
 * one whose player is still on the server. False when there is none.
 */
bool Takeover_Current(int kind, bool presentOnly, TakeoverClaim claim)
{
	for (int i = s_hClaims[kind].Length - 1; i >= 0; i--)
	{
		s_hClaims[kind].GetArray(i, claim, sizeof(claim));
		if (!presentOnly || GetClientOfUserId(claim.userid) != 0)
		{
			return true;
		}
	}
	return false;
}

/** True when `client` holds the claim that counts now. */
bool Takeover_Holds(int kind, int client, bool presentOnly)
{
	TakeoverClaim claim;
	return Takeover_Current(kind, presentOnly, claim) && claim.userid == GetClientUserId(client);
}

/** Seconds until anyone on this server can take a claim of `kind` over (0 = now). */
int Takeover_CooldownLeft(int kind)
{
	if (s_fLastClaim[kind] <= 0.0)
	{
		return 0;
	}
	float left = s_fLastClaim[kind] + TAKEOVER_COOLDOWN - GetEngineTime();
	return left > 0.0 ? RoundToCeil(left) : 0;
}

/**
 * Record a claim of `client`. `previous` gets the claim it took over; false
 * when nobody held one. An older claim of the same player is dropped.
 */
bool Takeover_Claim(int kind, int client, const char[] value, bool presentOnly, TakeoverClaim previous)
{
	bool had = Takeover_Current(kind, presentOnly, previous);
	int userid = GetClientUserId(client);
	TakeoverClaim claim;
	for (int i = s_hClaims[kind].Length - 1; i >= 0; i--)
	{
		s_hClaims[kind].GetArray(i, claim, sizeof(claim));
		if (claim.userid == userid)
		{
			s_hClaims[kind].Erase(i);
		}
	}
	while (s_hClaims[kind].Length >= TAKEOVER_MAX_CLAIMS)
	{
		s_hClaims[kind].Erase(0);
	}
	claim.userid = userid;
	if (!GetClientAuthId(client, AuthId_SteamID64, claim.steamId, sizeof(claim.steamId)))
	{
		strcopy(claim.steamId, sizeof(claim.steamId), "unknown");
	}
	Titan_CleanClientName(client, claim.name, sizeof(claim.name));
	strcopy(claim.value, sizeof(claim.value), value);
	s_hClaims[kind].PushArray(claim, sizeof(claim));
	s_fLastClaim[kind] = GetEngineTime();
	return had && previous.userid != userid;
}

/** The chat refusal of a claim still cooling down (the item is not spent). */
void Takeover_PrintCooldown(int client, int kind)
{
	int left = Takeover_CooldownLeft(kind);
	Titan_PrintPlain(client, "\x07FF4040Someone just used one. Try again in %d %s. The item was not consumed.",
		left, left == 1 ? "second" : "seconds");
}
