// Spawn points for supply drops, vaults, faucets, chests, item drops and
// oddities, from the shared spot finder (include/titan/spots.inc, #948): a
// random nav mesh spot first, then near a player, then near a health or ammo
// pack, each checked for ground, room, spawn rooms, hurt triggers, objectives,
// players, spacing and team fairness. Positions are picked every 30-40 s and
// used when the event fires; a slot keeps its last point when no spot passes.
// Both searches take a few tries at a time, the oddities after the rest: in one frame they held the server up (#2204, #4630).
// A supply drop picks a fresh spot when it fires instead, away from the last
// few drops (#1042). Staff see fresh picks with sm_spots. Loot thrown out of a
// drop, faucet, chest or player lands on a reachable floor point (#1295).

#define SPOTS_SUPPLY 9 // drop, vault, faucet, 3 chests, 3 item drops
#define LOOT_LAND_TRIES 4
#define LOOT_LAND_MIN 32.0
#define LOOT_LAND_MAX 160.0

static bool s_bSpotsLogged;
static float s_flDropRecent[SUPPLYDROP_RECENT][3];
static int s_iDropRecentCount;
static int s_iDropRecentNext;

void Spots_Register()
{
	RegAdminCmd("sm_spots", Command_Spots, ADMFLAG_GENERIC, "Show where the spot finder would put drops now (20 s); optional count 1-16");
}

void Spots_OnMapStart()
{
	TitanSpots_OnMapStart();
	s_bSpotsLogged = false;
}

/**
 * Log the first search of each map, then a short search at most every 10
 * minutes (a map without a nav mesh comes up short on most searches).
 */
static void Spots_Log(int found, int want, const TitanSpotSource[] sources, const char[] who)
{
	static int lastShort;
	int now = GetTime();
	if (s_bSpotsLogged && (found == want || now - lastShort < 600))
	{
		return;
	}
	if (found < want)
	{
		lastShort = now;
	}
	s_bSpotsLogged = true;
	char line[512];
	TitanSpots_Summary(who, found, want, sources, line, sizeof(line));
	LogMessage("%s", line);
}

public Action Timer_SavePositions(Handle timer)
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = SPOTS_SUPPLY;
	TitanSpots_FindSpread(opt, Spots_SupplyFound);
	return Plugin_Continue;
}

static void Spots_SupplyFound(int found)
{
	Spots_Log(found, SPOTS_SUPPLY, g_nTitanSpotsSpread, "supply");
	int next = 0;
	Spots_Take(found, next, g_flPosSupplyDrop);
	Spots_Take(found, next, g_flPosVault);
	Spots_Take(found, next, g_flPosFaucet);
	for (int i = 0; i < 3; i++)
	{
		Spots_Take(found, next, g_flPosSupplyChest[i]);
		Spots_Take(found, next, g_flPosItemDrop[i]);
	}
	TitanSpotOptions opt;
	opt.Init();
	opt.count = sizeof(g_flPosOddity);
	opt.minSpacing = 384.0;
	TitanSpots_FindSpread(opt, Spots_OddityFound);
}

static void Spots_OddityFound(int found)
{
	Spots_Log(found, sizeof(g_flPosOddity), g_nTitanSpotsSpread, "oddity");
	int next = 0;
	for (int i = 0; i < sizeof(g_flPosOddity); i++)
	{
		Spots_Take(found, next, g_flPosOddity[i]);
	}
}

/** A new map or schedule: no last drops to keep away from. */
void Spots_ForgetDrops()
{
	s_iDropRecentCount = 0;
	s_iDropRecentNext = 0;
}

void Spots_RememberDrop(const float spot[3])
{
	s_flDropRecent[s_iDropRecentNext] = spot;
	s_iDropRecentNext = (s_iDropRecentNext + 1) % SUPPLYDROP_RECENT;
	if (s_iDropRecentCount < SUPPLYDROP_RECENT)
	{
		s_iDropRecentCount++;
	}
}

/** Distance from `pos` to the nearest of the last drops, SPOTS_FAR when there were none. */
float Spots_DropApart(const float pos[3])
{
	float nearest = SPOTS_FAR;
	for (int i = 0; i < s_iDropRecentCount; i++)
	{
		float d = GetVectorDistance(pos, s_flDropRecent[i]);
		nearest = d < nearest ? d : nearest;
	}
	return nearest;
}

/**
 * A fresh spot for a supply drop (#1042): new candidates from the spot finder
 * plus the last saved pick, and a random one of them at least SUPPLYDROP_APART
 * from the last few drops. With `anyFar` the one farthest from them will do.
 */
bool Spots_PickDrop(float out[3], bool anyFar)
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = SUPPLYDROP_CANDIDATES;
	opt.minSpacing = 256.0;
	opt.remember = false;
	float spots[TITAN_SPOTS_MAX + 1][3];
	TitanSpotSource sources[TITAN_SPOTS_MAX + 1];
	int found = TitanSpots_Find(spots, sources, opt);
	if (Util_IsSpot(g_flPosSupplyDrop))
	{
		spots[found++] = g_flPosSupplyDrop;
	}
	if (found == 0)
	{
		return false;
	}
	int start = GetRandomInt(0, found - 1), best = -1;
	float bestApart = -1.0;
	for (int n = 0; n < found; n++)
	{
		int i = (start + n) % found;
		if (!Util_IsSpot(spots[i]))
		{
			continue;
		}
		float apart = Spots_DropApart(spots[i]);
		if (apart >= SUPPLYDROP_APART)
		{
			out = spots[i];
			return true;
		}
		if (apart > bestApart)
		{
			bestApart = apart;
			best = i;
		}
	}
	if (anyFar && best != -1)
	{
		out = spots[best];
		return true;
	}
	return false;
}

/**
 * Where one piece of thrown loot comes down (#1295): a floor point 32-160
 * units from `origin` that a player can walk to from it in a straight line
 * (fences and player clips stop the walk; physics loot used to fly over
 * them), with walkable ground under it and, on a map with a nav mesh, a nav
 * area a team can reach. A few random tries, then the floor under `origin`:
 * the drop's or faucet's own spot.
 */
void Spots_LootLanding(const float origin[3], float out[3])
{
	static const float mins[3] = { -16.0, -16.0, 0.0 };
	static const float maxs[3] = { 16.0, 16.0, 48.0 };
	float base[3], start[3], end[3], ground[3];
	if (!TitanSpots_Ground(origin, base))
	{
		base = origin;
	}
	start = base;
	start[2] += 18.0;
	char reason[64];
	for (int i = 0; i < LOOT_LAND_TRIES; i++)
	{
		float angle = GetRandomFloat(0.0, 6.283185);
		float dist = GetRandomFloat(LOOT_LAND_MIN, LOOT_LAND_MAX);
		end = start;
		end[0] += Cosine(angle) * dist;
		end[1] += Sine(angle) * dist;
		TR_TraceHullFilter(start, end, mins, maxs, MASK_PLAYERSOLID_BRUSHONLY, TitanSpots_TraceWorld);
		if (TR_StartSolid())
		{
			break; // no player fits here, so no walk from here either
		}
		float walked = TR_GetFraction() * dist - 16.0;
		if (walked < LOOT_LAND_MIN)
		{
			continue;
		}
		end = start;
		end[0] += Cosine(angle) * walked;
		end[1] += Sine(angle) * walked;
		if (TitanSpots_Ground(end, ground) && TitanSpots_NavOk(ground, reason, sizeof(reason)))
		{
			out = ground;
			return;
		}
	}
	out = base;
}

/**
 * A throw from `from` that comes down on a Spots_LootLanding point near it
 * (#1295): a random upward speed as before, and just the sideways speed that
 * lands on the point under sv_gravity (no more random 300 u/s sideways).
 */
void Spots_LootThrow(const float from[3], float vel[3])
{
	static ConVar gravity;
	if (gravity == null)
	{
		gravity = FindConVar("sv_gravity");
	}
	float land[3];
	Spots_LootLanding(from, land);
	float g = gravity != null && gravity.FloatValue > 0.0 ? gravity.FloatValue : 800.0;
	float rise = land[2] + 8.0 - from[2];
	float up = GetRandomFloat(300.0, 500.0);
	if (rise > 0.0 && up < SquareRoot(2.0 * g * rise) + 50.0)
	{
		up = SquareRoot(2.0 * g * rise) + 50.0;
	}
	float t = (up + SquareRoot(up * up - 2.0 * g * rise)) / g;
	vel[0] = (land[0] - from[0]) / t;
	vel[1] = (land[1] - from[1]) / t;
	vel[2] = up;
}

/** The next spot of the search that just ended; the slot keeps its last one when there is none. */
static void Spots_Take(int found, int &next, float slot[3])
{
	if (next < found)
	{
		slot = g_flTitanSpotsSpread[next++];
	}
}

public Action Command_Spots(int client, int args)
{
	if (!Titan_IsValidClient(client, false))
	{
		ReplyToCommand(client, "%sIn-game only.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	TitanSpotOptions opt;
	opt.Init();
	int wanted = args > 0 ? GetCmdArgInt(1) : 8;
	opt.count = wanted < 1 ? 1 : (wanted > TITAN_SPOTS_MAX ? TITAN_SPOTS_MAX : wanted);
	opt.remember = false;
	float spots[TITAN_SPOTS_MAX][3];
	TitanSpotSource sources[TITAN_SPOTS_MAX];
	int found = TitanSpots_Find(spots, sources, opt);
	TitanSpots_Show(client, spots, sources, found);
	char line[512], source[16];
	TitanSpots_Summary("sm_spots", found, opt.count, sources, line, sizeof(line));
	LogAction(client, -1, "\"%L\" ran sm_spots: %s", client, line);
	PrintToConsole(client, "%s", line);
	for (int i = 0; i < found; i++)
	{
		TitanSpots_SourceName(sources[i], source, sizeof(source));
		bool outdoor = TitanSpots_IsOutdoor(spots[i]);
		PrintToConsole(client, "#%d %s %.0f %.0f %.0f %s", i + 1, source, spots[i][0], spots[i][1], spots[i][2], outdoor ? "outdoor" : "indoor");
		LogMessage("spot #%d %s %.0f %.0f %.0f %s", i + 1, source, spots[i][0], spots[i][1], spots[i][2], outdoor ? "outdoor" : "indoor");
	}
	Titan_PrintToChat(client, "%d of %d spots shown for 20 s: green nav, yellow near a player, orange near a pack. Details in console.", found, opt.count);
	return Plugin_Handled;
}
