// titan-autoplay: what a bot does about the place where it hangs (#1417).

#define HANG_LEAVE 60.0       // seconds that it leaves a supply alone
#define HANG_FLIES 600.0      // no ground this far below: the mesh has no area for it

int g_iLostOff;  // links left out because a bot got no nearer, for the trial
int g_iHangLeft; // supplies left alone, for the trial

/**
 * It gets nowhere on its way: its next routes leave this link out, if there is another way. A supply is not worth a
 * second try: it takes another one for a minute. On Orange Transport a small health kit lies in a shaft, behind a
 * barrier that the mesh does not know, and hurt bots stood above it for 15 seconds.
 */
void Hang_At(int client, const float from[3], bool moved)
{
	int bad = g_iNavBad;
	Nav_Hangs(client, from);
	g_iLostOff += moved ? g_iNavBad - bad : 0;
	GoalKind kind = g_Goal[client].kind;
	if (kind == Goal_Health || kind == Goal_Ammo || kind == Goal_Cash)
	{
		Sense_Leave(client, g_Goal[client].pos, HANG_LEAVE);
		g_Goal[client].next = 0.0;
		g_iHangLeft++;
	}
	else if (kind == Goal_Flee)
	{
		Goal_Shun(client); // with a boss behind it, another way at once (#6319)
	}
}

/** High in the air, thrown there by a blast or a train: there is no route from here, so it asks when it is down. */
bool Hang_Flies(int client, const float from[3])
{
	if ((GetEntityFlags(client) & (FL_ONGROUND | FL_INWATER)) != 0)
	{
		return false;
	}
	float low[3];
	low = from;
	low[2] -= HANG_FLIES;
	TR_TraceRayFilter(from, low, MASK_PLAYERSOLID, RayType_EndPoint, Hang_NoPlayers);
	return !TR_DidHit();
}

static bool Hang_NoPlayers(int entity, int mask)
{
	return entity < 1 || entity > MaxClients;
}
