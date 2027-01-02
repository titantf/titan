// titan-infection: Zombie Escape's end (titantf/titan#336). Stock maps have no escape route, so the plugin picks one:
// for the last seconds a way out is open at a place where humans walked this round, so it can be reached. Whoever is
// alive there when the clock ends got away.

#define EVAC_OPEN_SECONDS 45
#define EVAC_TRAIL 48         // places remembered
#define EVAC_TRAIL_SECONDS 4  // one more every so often
#define EVAC_FAR 1200.0       // from the middle of the humans, when there is such a place
#define EVAC_MARK_ID 33610

static float s_flTrail[EVAC_TRAIL][3];
static int s_iTrail; // places seen, the ring starts over after EVAC_TRAIL
static float s_flEvac[3];
static bool s_bOpen;
static int s_iBeam;

void Evac_Precache()
{
	s_iBeam = PrecacheModel("materials/sprites/laserbeam.vmt", true);
}

void Evac_Clear()
{
	s_iTrail = 0;
	if (!s_bOpen)
	{
		return;
	}
	s_bOpen = false;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i))
		{
			Inf_Unmark(i, EVAC_MARK_ID);
		}
	}
}

bool Evac_IsOpen()
{
	return s_bOpen;
}

/** Living humans at the way out. */
int Evac_Safe()
{
	int count = 0;
	float pos[3];
	for (int i = 1; i <= MaxClients && s_bOpen; i++)
	{
		if (Inf_IsLivingHuman(i))
		{
			GetClientAbsOrigin(i, pos);
			count += Rules_AtEvac(pos, s_flEvac) ? 1 : 0;
		}
	}
	return count;
}

/** Once a second in a round of Zombie Escape. */
void Evac_Tick()
{
	if (g_iTimeLeft % EVAC_TRAIL_SECONDS == 0 && !s_bOpen)
	{
		Evac_Remember();
	}
	if (!s_bOpen && g_iTimeLeft == EVAC_OPEN_SECONDS)
	{
		Evac_Open();
	}
	if (s_bOpen)
	{
		Evac_Draw();
	}
}

/** Where a random human stands now, when anybody could walk there. */
static void Evac_Remember()
{
	int client = 0, seen = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Inf_IsLivingHuman(i) && (GetEntityFlags(i) & FL_ONGROUND) && GetRandomInt(0, seen++) == 0)
		{
			client = i;
		}
	}
	if (client == 0)
	{
		return;
	}
	float pos[3];
	char reason[64];
	GetClientAbsOrigin(client, pos);
	if (TitanSpots_PointOk(pos, "zombie-escape", reason, sizeof(reason), false))
	{
		s_flTrail[s_iTrail % EVAC_TRAIL] = pos;
		s_iTrail++;
	}
}

static void Evac_Open()
{
	int places = s_iTrail < EVAC_TRAIL ? s_iTrail : EVAC_TRAIL;
	if (places > 0)
	{
		Evac_Choose(places);
	}
	else
	{
		TitanSpotOptions opt;
		opt.Init();
		opt.remember = false;
		opt.side = TitanSpotSide_Any;
		float spots[1][3];
		TitanSpotSource sources[1];
		if (TitanSpots_Find(spots, sources, opt) < 1)
		{
			LogMessage("Zombie Escape: no place for a way out on this map, being alive at the end is enough");
			return;
		}
		s_flEvac = spots[0];
	}
	s_bOpen = true;
	Inf_Sound(SOUND_EVAC);
	PrintToChatAll("%sThe way out is open! Humans at the marker when the clock ends get away.", TITAN_PLAIN);
}

/** A random remembered place far from the middle of the humans, else the farthest one. */
static void Evac_Choose(int places)
{
	float middle[3], pos[3];
	int humans = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Inf_IsLivingHuman(i))
		{
			GetClientAbsOrigin(i, pos);
			AddVectors(middle, pos, middle);
			humans++;
		}
	}
	if (humans > 0)
	{
		ScaleVector(middle, 1.0 / float(humans));
	}
	int far = 0;
	float best = -1.0;
	for (int i = 0; i < places; i++)
	{
		float distance = GetVectorDistance(middle, s_flTrail[i]);
		if (distance >= EVAC_FAR && GetRandomInt(0, far++) == 0)
		{
			s_flEvac = s_flTrail[i];
		}
		if (far == 0 && distance > best)
		{
			best = distance;
			s_flEvac = s_flTrail[i];
		}
	}
}

/** The ring and the marker, for both teams: the last fight is there. */
static void Evac_Draw()
{
	int color[4] = { 80, 220, 120, 255 };
	float base[3];
	base = s_flEvac;
	base[2] += 8.0;
	TE_SetupBeamRingPoint(base, RULES_SAFE_RADIUS * 2.0 - 2.0, RULES_SAFE_RADIUS * 2.0, s_iBeam, 0, 0, 10, 1.1, 6.0, 0.0, color, 0, 0);
	TE_SendToAll();
	if (g_iTimeLeft % 4 != 0 && g_iTimeLeft != EVAC_OPEN_SECONDS)
	{
		return;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i))
		{
			Inf_Mark(i, EVAC_MARK_ID, s_flEvac, 64.0, 5.5, "Way out");
		}
	}
}
