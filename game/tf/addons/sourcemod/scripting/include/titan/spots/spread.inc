// A search of include/titan/spots.inc that takes its time (titantf/titan#4630):
// the same candidates, sources and checks as TitanSpots_Find(), but a few
// tries ten times a second, not all in one frame. A search that finds little
// tries up to 192 candidates; in one frame that took half of the frame.
//
// Use:
//   TitanSpots_FindSpread(opt, OnSpots);
//   void OnSpots(int found) // g_flTitanSpotsSpread and g_nTitanSpotsSpread hold them
// One search at a time per plugin: a new one takes the place of one that runs.
// A search does not outlive the map.
#if defined _titan_spots_spread_included
 #endinput
#endif
#define _titan_spots_spread_included

#include <titan/spots>

#define TITAN_SPOTS_SPREAD_TRIES 8 // candidates at a time
#define TITAN_SPOTS_SPREAD_EVERY 0.1

typedef TitanSpotsFound = function void (int found);

// What the last search found.
stock float g_flTitanSpotsSpread[TITAN_SPOTS_MAX][3];
stock TitanSpotSource g_nTitanSpotsSpread[TITAN_SPOTS_MAX];

static TitanSpotOptions s_SpreadOpt;
static Function s_fnSpreadDone = INVALID_FUNCTION;
static int s_iSpreadSearch;                  // the search that runs: the timer of an older one stops
static int s_iSpreadFound;
static TitanSpotSource s_nSpreadSource;      // where the candidates come from now
static int s_iSpreadTried;                   // of this source
static float s_flSpreadNav[TITAN_SPOTS_NAV_BATCH][3];
static int s_iSpreadNav;                     // nav candidates that are left
static int s_iSpreadStarts[TITAN_SPOTS_STARTS]; // players or packs to start from, as references
static int s_iSpreadStartCount;

/** TitanSpots_Find() over the next one to three seconds; `done` gets how many it found. */
void TitanSpots_FindSpread(const TitanSpotOptions opt, TitanSpotsFound done)
{
	s_SpreadOpt = opt;
	s_SpreadOpt.count = opt.count < 1 ? 1 : (opt.count > TITAN_SPOTS_MAX ? TITAN_SPOTS_MAX : opt.count);
	s_fnSpreadDone = done;
	s_iSpreadFound = 0;
	TitanSpots_SpreadFrom(TitanSpotSource_Nav);
	TitanSpots_ClearRejects();
	TitanSpots_ReadMap();
	CreateTimer(TITAN_SPOTS_SPREAD_EVERY, TitanSpots_SpreadTimer, ++s_iSpreadSearch, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** Nobody wants the spots any more: `done` is not called. */
stock void TitanSpots_StopSpread()
{
	s_iSpreadSearch++;
}

public Action TitanSpots_SpreadTimer(Handle timer, int search)
{
	if (search != s_iSpreadSearch)
	{
		return Plugin_Stop;
	}
	for (int n = 0; n < TITAN_SPOTS_SPREAD_TRIES; n++)
	{
		if (s_iSpreadFound < s_SpreadOpt.count && TitanSpots_SpreadTry())
		{
			continue;
		}
		if (s_SpreadOpt.remember)
		{
			TitanSpots_Remember(g_flTitanSpotsSpread, s_iSpreadFound);
		}
		Call_StartFunction(null, s_fnSpreadDone); // last: it may start the next search
		Call_PushCell(s_iSpreadFound);
		Call_Finish();
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

static void TitanSpots_SpreadFrom(TitanSpotSource source)
{
	s_nSpreadSource = source;
	s_iSpreadTried = 0;
	s_iSpreadNav = 0;
	s_iSpreadStartCount = 0;
	if (source == TitanSpotSource_Player)
	{
		s_iSpreadStartCount = TitanSpots_ListPlayers(s_iSpreadStarts);
	}
	else if (source == TitanSpotSource_Item)
	{
		s_iSpreadStartCount = TitanSpots_ListPacks(s_iSpreadStarts);
	}
	for (int i = 0; i < s_iSpreadStartCount; i++)
	{
		s_iSpreadStarts[i] = EntIndexToEntRef(s_iSpreadStarts[i]); // they may go before their turn
	}
}

/** One candidate; false when every source has had its tries. */
static bool TitanSpots_SpreadTry()
{
	float from[3], pos[3], spot[3];
	while (s_iSpreadTried >= s_SpreadOpt.maxTries || !TitanSpots_SpreadNext(from))
	{
		if (s_nSpreadSource == TitanSpotSource_Item)
		{
			return false;
		}
		TitanSpots_SpreadFrom(s_nSpreadSource == TitanSpotSource_Nav ? TitanSpotSource_Player : TitanSpotSource_Item);
	}
	s_iSpreadTried++;
	bool nav = s_nSpreadSource == TitanSpotSource_Nav;
	pos = from;
	if ((nav || TitanSpots_Walk(from, pos))
		&& TitanSpots_Check(pos, s_SpreadOpt, g_flTitanSpotsSpread, s_iSpreadFound, spot)
		&& (nav || TitanSpots_Reachable(spot)))
	{
		g_flTitanSpotsSpread[s_iSpreadFound] = spot;
		g_nTitanSpotsSpread[s_iSpreadFound++] = s_nSpreadSource;
	}
	return true;
}

/** The next nav candidate, or a player or pack to start from; false when the source has none. */
static bool TitanSpots_SpreadNext(float from[3])
{
	if (s_nSpreadSource == TitanSpotSource_Nav)
	{
		if (s_iSpreadNav == 0)
		{
			s_iSpreadNav = TitanSpots_NavCandidates(s_flSpreadNav, TITAN_SPOTS_NAV_BATCH);
		}
		if (s_iSpreadNav == 0)
		{
			return false;
		}
		from = s_flSpreadNav[--s_iSpreadNav];
		return true;
	}
	while (s_iSpreadStartCount > 0)
	{
		int i = GetRandomInt(0, s_iSpreadStartCount - 1);
		int ent = EntRefToEntIndex(s_iSpreadStarts[i]);
		if (ent != INVALID_ENT_REFERENCE)
		{
			GetEntPropVector(ent, Prop_Data, "m_vecAbsOrigin", from);
			return true;
		}
		s_iSpreadStarts[i] = s_iSpreadStarts[--s_iSpreadStartCount]; // it left the server or was removed
	}
	return false;
}
