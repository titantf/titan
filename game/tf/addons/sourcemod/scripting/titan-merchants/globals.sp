// titan-merchants: what the modules share.

enum struct Merchant
{
	bool out;            // he has a place on this map
	bool egg;            // his easter egg is on
	bool toldGone;       // the log has why he is not back yet
	float at[3];         // his feet
	float yaw;           // his own direction
	float feet;          // the yaw his prop has now
	float head;          // how far his head is turned from it, to the left is more
	bool turning;        // his feet are on the way
	int looksAt;         // the player he looks at, 0 for nobody
	int prop;            // entity reference
	float backAt;        // game time to put him back after the map was cleared, 0.0 = he stands
	float quietUntil;    // game time his bubble is up, and a little longer
	float voiceAt;       // game time he may be heard again
	float hoverAt;       // game time of his next line for somebody who only looks
	int pokes;
	float pokedAt;
}

Merchant g_Merchant[MERCHANT_COUNT];

ConVar g_cvEnabled;
ConVar g_cvModes;
ConVar g_cvDrop;

int g_Met[MAXPLAYERS + 1];     // bits: merchants this player came near on this map
int g_Greeted[MAXPLAYERS + 1]; // bits: merchants this player used on this map
float g_UsedAt[MAXPLAYERS + 1];

void Merchants_ResetClient(int client)
{
	g_Met[client] = 0;
	g_Greeted[client] = 0;
	g_UsedAt[client] = 0.0;
}

/** A human player who is alive. */
bool Merchants_IsPlayer(int client)
{
	return Titan_IsValidClient(client, false) && IsPlayerAlive(client);
}

/** No wall between the player's eyes and his face. */
bool Merchants_Sees(int client, int who)
{
	float eyes[3], face[3];
	GetClientEyePosition(client, eyes);
	face = g_Merchant[who].at;
	face[2] += 64.0;
	TR_TraceRayFilter(eyes, face, MASK_SOLID_BRUSHONLY, RayType_EndPoint, TitanSpots_TraceWorld);
	return !TR_DidHit();
}
