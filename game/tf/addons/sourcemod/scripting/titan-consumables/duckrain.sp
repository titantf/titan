// titan-consumables: the Duck Rain (titantf/titan#935). For DUCKRAIN_SECONDS ducks
// fall on random places all over the map, DUCKRAIN_PER_TICK every DUCKRAIN_TICK
// seconds, and anyone can pick them up.
//
// A duck is an XP badge of titan-supply with another model (TitanSupply_DropDuck):
// the site decides the XP and its hourly limit of badges counts every duck. This
// plugin never names an amount.
//
// The places come from <titan/spots>: ground players can walk to, outside the
// spawn rooms. One rain at a time and DUCKRAIN_COOLDOWN seconds between two of them,
// for the whole server. It ends with its time, the round, the map and the plugin.
// Ducks still on the ground go after 30 seconds, like every floor badge.

#define DUCKRAIN_SECONDS 30.0
#define DUCKRAIN_TICK 2.5
#define DUCKRAIN_PER_TICK 2
#define DUCKRAIN_COOLDOWN 300 // seconds, for the whole server
#define DUCKRAIN_HEIGHT 450.0 // above the ground, or under the ceiling
#define DUCKRAIN_NATIVE "TitanSupply_DropDuck"
#define DUCKRAIN_SOUND "ambient/bumper_car_quack9.wav"

static Handle s_hDuckTimer;
static int s_iDuckAt;       // GetTime() of the last rain on this server, 0 = never
static int s_iDuckTicks;    // of the running rain
static int s_iDuckDropped;
static int s_iDuckNext;     // the next place in s_flDuckSpots
static int s_iDuckSpots;
static float s_flDuckSpots[TITAN_SPOTS_MAX][3];

void DuckRain_Precache()
{
	PrecacheSound(DUCKRAIN_SOUND);
}

/** titan-supply is loaded and has the native. */
static bool DuckRain_Available()
{
	return GetFeatureStatus(FeatureType_Native, DUCKRAIN_NATIVE) == FeatureStatus_Available;
}

/** Refusals before the consume: the Duck Rain is not spent. */
bool DuckRain_CheckUsable(int client)
{
	if (Cons_RefusePayless(client, "Duck Rain"))
	{
		return false;
	}
	int left = Conjure_CooldownLeft(s_iDuckAt, DUCKRAIN_COOLDOWN);
	if (!DuckRain_Available())
	{
		Titan_PrintPlain(client, "\x07FF4040Duck Rain does not work on this server right now. The item was not consumed.");
		return false;
	}
	if (s_hDuckTimer != null)
	{
		Titan_PrintPlain(client, "\x07FF4040It is already raining ducks. The item was not consumed.");
		return false;
	}
	if (left > 0)
	{
		Cons_PrintCooldown(client, "Duck Rain", left);
		return false;
	}
	return true;
}

/** Applied consume. False = refund. */
bool DuckRain_Apply(int client)
{
	if (!DuckRain_Available() || s_hDuckTimer != null || Conjure_CooldownLeft(s_iDuckAt, DUCKRAIN_COOLDOWN) > 0)
	{
		return false; // somebody else's went first
	}
	s_iDuckSpots = 0;
	DuckRain_FindSpots();
	if (s_iDuckSpots == 0)
	{
		LogMessage("Duck Rain: no place for a duck on this map, %L gets the item back", client);
		return false;
	}
	s_iDuckAt = GetTime();
	s_iDuckTicks = 0;
	s_iDuckDropped = 0;
	s_hDuckTimer = CreateTimer(DUCKRAIN_TICK, Timer_DuckRain, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	EmitSoundToAll(DUCKRAIN_SOUND);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s made it \x07008EC1Rain Ducks\x01: grab them all over the map for XP, for %d seconds!", name, RoundToFloor(DUCKRAIN_SECONDS));
	LogMessage("Duck Rain: %L started it, %d places", client, s_iDuckSpots);
	return true;
}

/** New places; the old ones stay when none are found. */
static void DuckRain_FindSpots()
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = TITAN_SPOTS_MAX;
	opt.minSpacing = 256.0;
	opt.playerClear = 0.0;
	opt.objectiveClear = 192.0;
	opt.side = TitanSpotSide_Any;
	opt.remember = false;
	TitanSpotSource sources[TITAN_SPOTS_MAX];
	int found = TitanSpots_Find(s_flDuckSpots, sources, opt);
	if (found > 0)
	{
		s_iDuckSpots = found;
	}
	s_iDuckNext = 0;
}

public Action Timer_DuckRain(Handle timer)
{
	if (!DuckRain_Available())
	{
		s_hDuckTimer = null; // this timer ends now; DuckRain_End must not kill it
		DuckRain_Ended("titan-supply is gone");
		return Plugin_Stop;
	}
	for (int i = 0; i < DUCKRAIN_PER_TICK; i++)
	{
		if (s_iDuckNext >= s_iDuckSpots)
		{
			DuckRain_FindSpots();
		}
		if (DuckRain_Drop(s_iDuckNext++))
		{
			s_iDuckDropped++;
		}
	}
	s_iDuckTicks++;
	if (s_iDuckTicks * DUCKRAIN_TICK >= DUCKRAIN_SECONDS)
	{
		s_hDuckTimer = null;
		DuckRain_Ended("time is up");
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

/** One duck over a place, as high as the ceiling allows. */
static bool DuckRain_Drop(int spot)
{
	float from[3], top[3];
	from[0] = s_flDuckSpots[spot][0];
	from[1] = s_flDuckSpots[spot][1];
	from[2] = s_flDuckSpots[spot][2] + 30.0;
	top = from;
	top[2] += DUCKRAIN_HEIGHT;
	TR_TraceRayFilter(from, top, MASK_SOLID, RayType_EndPoint, Cons_TraceIgnorePlayers);
	if (TR_DidHit())
	{
		TR_GetEndPosition(top);
		top[2] -= 40.0;
	}
	if (top[2] < from[2])
	{
		top[2] = from[2];
	}
	return TitanSupply_DropDuck(top);
}

/** Stop a running rain. The ducks on the ground stay for their 30 seconds. */
void DuckRain_End(const char[] reason)
{
	if (s_hDuckTimer == null)
	{
		return;
	}
	Titan_ClearTimer(s_hDuckTimer);
	DuckRain_Ended(reason);
}

static void DuckRain_Ended(const char[] reason)
{
	LogMessage("Duck Rain: over after %d ducks (%s)", s_iDuckDropped, reason);
}

/** TIMER_FLAG_NO_MAPCHANGE closes the timer. */
void DuckRain_OnMapEnd()
{
	if (s_hDuckTimer != null)
	{
		s_hDuckTimer = null;
		DuckRain_Ended("the map ended");
	}
	s_iDuckAt = 0;
	s_iDuckSpots = 0;
	s_iDuckNext = 0;
}
