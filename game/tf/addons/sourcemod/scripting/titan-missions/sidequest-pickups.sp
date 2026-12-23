// titan-missions: what the pickup and cart races share (#941 items 3, 4, 5,
// 7: goldrush, ducks, heist, cart). Their props are stock TF2 models,
// non-solid, with a gold tf_glow outline; each is checked on disk once a map
// (else the gift box) and a spawn is skipped when the server is short of
// edicts (Titan_CanSpawnEntity). At most SQ_PICKUP_MAX pickups are out at
// once (a prop and a glow each, 16 entities at most), the heist has one
// briefcase and the cart race one cart. One fast timer (SQ_PICKUP_FAST)
// takes pickups, follows the briefcase and moves the cart between the
// director's half-second ticks; it stops itself once none of these kinds
// runs. Everything is removed at every end (SideQuestRace_End), on map
// change (OnMapStart forgets the old map's references) and when the plugin
// unloads.

#define SQ_PICKUP_MAX 8           // pickups out at once (annotations SQ_ANNOTATION_ID + 10..17)
#define SQ_PICKUP_REACH 64.0      // a player this close on the ground takes it
#define SQ_PICKUP_HEIGHT 72.0
#define SQ_PICKUP_FAST 0.1
#define SQ_PICKUP_SPACING 384.0
#define SQ_PICKUP_SPIN 90.0       // degrees a second: they turn as TF2's own pickups
#define SQ_PICKUP_FALLBACK "models/items/tf_gift.mdl"

#define SQ_GOLD_MODEL "models/props_mining/ingot001.mdl" // the gold ingot (no stock Australium bar model exists)
#define SQ_GOLD_SOUND "mvm/mvm_money_pickup.wav"
#define SQ_DUCK_MODEL "models/workshop/player/items/pyro/eotl_ducky/eotl_bonus_duck.mdl"
#define SQ_DUCK_FALLBACK "models/items/target_duck.mdl"
#define SQ_DUCK_SOUND "misc/halloween/duck_pickup_pos_01.wav"
#define SQ_DUCK_QUACK "ambient/bumper_car_quack9.wav"
#define SQ_CASE_MODEL "models/flag/briefcase.mdl"
#define SQ_CASE_SOUND "misc/doomsday_pickup.wav"
#define SQ_CART_MODEL "models/props_trainyard/bomb_cart.mdl"
#define SQ_CART_FALLBACK "models/props_2fort/miningcrate001.mdl"

char g_sSqGoldModel[PLATFORM_MAX_PATH];
char g_sSqDuckModel[PLATFORM_MAX_PATH];
char g_sSqCaseModel[PLATFORM_MAX_PATH];
char g_sSqCartModel[PLATFORM_MAX_PATH];

static Handle s_hSqFast;
static int s_iSqPickup[SQ_PICKUP_MAX];
static int s_iSqPickupGlow[SQ_PICKUP_MAX];
static bool s_bSqPickupOut[SQ_PICKUP_MAX];
static float s_flSqPickupAt[SQ_PICKUP_MAX][3];
static float s_flSqPickupNext[SQ_PICKUP_MAX]; // engine time: back (gold rush) or the next hop (ducks)
static int s_iSqPickupSlots;                  // slots this race uses
static float s_flSqPickupRespawn;             // seconds after a take; 0: never back
static char s_sSqPickupModel[PLATFORM_MAX_PATH];
static char s_sSqPickupSound[PLATFORM_MAX_PATH];

static void SideQuestPickups_Model(char[] out, int maxlen, const char[] model, const char[] fallback)
{
	strcopy(out, maxlen, FileExists(model, true) ? model : fallback);
	PrecacheModel(out, true);
}

/** The old map's entities are gone; the models are picked and everything is precached. */
void SideQuestPickups_OnMapStart()
{
	s_hSqFast = null;
	s_iSqPickupSlots = 0;
	for (int slot = 0; slot < SQ_PICKUP_MAX; slot++)
	{
		s_iSqPickup[slot] = INVALID_ENT_REFERENCE;
		s_iSqPickupGlow[slot] = INVALID_ENT_REFERENCE;
		s_bSqPickupOut[slot] = false;
	}
	SideQuestPickups_Model(g_sSqGoldModel, sizeof(g_sSqGoldModel), SQ_GOLD_MODEL, SQ_PICKUP_FALLBACK);
	SideQuestPickups_Model(g_sSqDuckModel, sizeof(g_sSqDuckModel), SQ_DUCK_MODEL, FileExists(SQ_DUCK_FALLBACK, true) ? SQ_DUCK_FALLBACK : SQ_PICKUP_FALLBACK);
	SideQuestPickups_Model(g_sSqCaseModel, sizeof(g_sSqCaseModel), SQ_CASE_MODEL, SQ_PICKUP_FALLBACK);
	SideQuestPickups_Model(g_sSqCartModel, sizeof(g_sSqCartModel), SQ_CART_MODEL, SQ_CART_FALLBACK);
	PrecacheSound(SQ_GOLD_SOUND, true);
	PrecacheSound(SQ_DUCK_SOUND, true);
	PrecacheSound(SQ_DUCK_QUACK, true);
	PrecacheSound(SQ_CASE_SOUND, true);
	SideQuestHeist_OnMapStart();
	SideQuestCart_OnMapStart();
}

void SideQuestPickups_Copy(float to[3], const float from[3])
{
	to[0] = from[0];
	to[1] = from[1];
	to[2] = from[2];
}

/** Is `kind` one of this file's races (they share the fast timer)? */
bool SideQuestPickups_IsOurs(int kind)
{
	return kind == SQ_KIND_GOLDRUSH || kind == SQ_KIND_DUCKS || kind == SQ_KIND_HEIST || kind == SQ_KIND_CART;
}

/** Removes an entity of ours by reference (never a player). */
void SideQuestPickups_Kill(int &ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity != INVALID_ENT_REFERENCE && entity > MaxClients)
	{
		RemoveEntity(entity);
	}
	ref = INVALID_ENT_REFERENCE;
}

/**
 * A non-solid prop at `at` named `name`, with a gold outline through walls
 * when `glowRef` is wanted (stock tf_glow finds its target by name, so every
 * prop gets its own). The prop's reference, or INVALID_ENT_REFERENCE.
 */
int SideQuestPickups_Prop(const char[] model, const char[] name, const float at[3], float yaw, int &glowRef, bool spin = false)
{
	glowRef = INVALID_ENT_REFERENCE;
	if (!Titan_CanSpawnEntity())
	{
		return INVALID_ENT_REFERENCE;
	}
	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop == -1)
	{
		return INVALID_ENT_REFERENCE;
	}
	float angles[3];
	angles[1] = yaw;
	DispatchKeyValue(prop, "targetname", name);
	DispatchKeyValue(prop, "model", model);
	DispatchKeyValue(prop, "solid", "0");
	DispatchKeyValue(prop, "disableshadows", "1");
	TeleportEntity(prop, at, angles, NULL_VECTOR);
	if (!DispatchSpawn(prop))
	{
		RemoveEntity(prop);
		return INVALID_ENT_REFERENCE;
	}
	if (spin)
	{
		// Turned by the engine (no-clip with an angular velocity), smooth on clients.
		float turn[3];
		turn[1] = SQ_PICKUP_SPIN;
		SetEntityMoveType(prop, MOVETYPE_NOCLIP);
		SetEntPropVector(prop, Prop_Data, "m_vecAngVelocity", turn);
	}
	int glow = Titan_CanSpawnEntity() ? CreateEntityByName("tf_glow") : -1;
	if (glow != -1)
	{
		DispatchKeyValue(glow, "target", name);
		DispatchKeyValue(glow, "GlowColor", "255 215 0 255");
		DispatchSpawn(glow);
		AcceptEntityInput(glow, "Enable");
		glowRef = EntIndexToEntRef(glow);
	}
	return EntIndexToEntRef(prop);
}

/** A ring on the ground at `at` in `team`'s colour (0: gold), white while contested. */
void SideQuestPickups_Ring(const float at[3], float radius, int team, bool contested)
{
	int color[4] = { 255, 255, 255, 255 };
	if (!contested && team == SQ_TEAM_RED)
	{
		color[1] = 64;
		color[2] = 64;
	}
	else if (!contested && team == SQ_TEAM_BLU)
	{
		color[0] = 80;
		color[1] = 160;
	}
	else if (!contested)
	{
		color[1] = 215;
		color[2] = 0;
	}
	float ground[3];
	ground[0] = at[0];
	ground[1] = at[1];
	ground[2] = at[2] + 8.0;
	float width = radius * 2.0;
	TE_SetupBeamRingPoint(ground, width - 1.0, width, g_iSqBeam, g_iSqHalo, 0, 15, SQ_TICK * 2.0 + 0.1, 6.0, 0.0, color, 0, 0);
	TE_SendToAll();
}

/** Up to `want` free nav spots (titan/spots.inc: never a spawn room or an objective), fair ones first. */
int SideQuestPickups_Spots(float spots[][3], int want, TitanSpotSide side, float spacing)
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = want;
	opt.minSpacing = spacing;
	opt.playerClear = 128.0;
	opt.side = side;
	TitanSpotSource sources[TITAN_SPOTS_MAX];
	return TitanSpots_Find(spots, sources, opt);
}

/** One spot for a pickup: fair to both teams, else anywhere. */
static bool SideQuestPickups_OneSpot(float spot[3])
{
	float spots[1][3];
	if (SideQuestPickups_Spots(spots, 1, TitanSpotSide_Fair, SQ_PICKUP_SPACING) < 1
		&& SideQuestPickups_Spots(spots, 1, TitanSpotSide_Any, SQ_PICKUP_SPACING) < 1)
	{
		return false;
	}
	spot[0] = spots[0][0];
	spot[1] = spots[0][1];
	spot[2] = spots[0][2];
	return true;
}

/** The fast timer runs while one of these races does. */
void SideQuestPickups_StartFast()
{
	if (s_hSqFast == null)
	{
		s_hSqFast = CreateTimer(SQ_PICKUP_FAST, SideQuestPickups_FastTimer, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action SideQuestPickups_FastTimer(Handle timer)
{
	if (!SideQuestPickups_IsOurs(g_iSqKind))
	{
		s_hSqFast = null;
		return Plugin_Stop;
	}
	switch (g_iSqKind)
	{
		case SQ_KIND_HEIST:
		{
			SideQuestHeist_Fast();
		}
		case SQ_KIND_CART:
		{
			SideQuestCart_Fast();
		}
		default:
		{
			SideQuestPickups_Fast();
		}
	}
	return Plugin_Continue;
}

/**
 * Gold rush and duck hunt: up to `want` pickups of `model` at fair spots (one
 * team's half filling in when fair spots run short, both halves alike).
 * `respawn`: seconds before a taken one comes back elsewhere, 0 for never.
 * Returns how many are out.
 */
int SideQuestPickups_Begin(const char[] model, const char[] sound, int want, float respawn)
{
	SideQuestPickups_RemovePickups();
	strcopy(s_sSqPickupModel, sizeof(s_sSqPickupModel), model);
	strcopy(s_sSqPickupSound, sizeof(s_sSqPickupSound), sound);
	s_flSqPickupRespawn = respawn;
	if (want > SQ_PICKUP_MAX)
	{
		want = SQ_PICKUP_MAX;
	}
	float spots[SQ_PICKUP_MAX][3];
	int found = SideQuestPickups_Spots(spots, want, TitanSpotSide_Fair, SQ_PICKUP_SPACING);
	int half = (want - found) / 2;
	if (half > 0)
	{
		float red[SQ_PICKUP_MAX][3];
		float blu[SQ_PICKUP_MAX][3];
		int reds = SideQuestPickups_Spots(red, half, TitanSpotSide_Red, SQ_PICKUP_SPACING);
		int blus = SideQuestPickups_Spots(blu, half, TitanSpotSide_Blue, SQ_PICKUP_SPACING);
		int pairs = reds < blus ? reds : blus; // as many on each half
		for (int i = 0; i < pairs; i++)
		{
			spots[found][0] = red[i][0];
			spots[found][1] = red[i][1];
			spots[found++][2] = red[i][2];
			spots[found][0] = blu[i][0];
			spots[found][1] = blu[i][1];
			spots[found++][2] = blu[i][2];
		}
	}
	s_iSqPickupSlots = found;
	int out = 0;
	for (int slot = 0; slot < found; slot++)
	{
		if (SideQuestPickups_Place(slot, spots[slot]))
		{
			out++;
		}
	}
	SideQuestPickups_StartFast();
	return out;
}

/** A pickup in `slot` at `spot`. */
static bool SideQuestPickups_Place(int slot, const float spot[3])
{
	char name[40];
	FormatEx(name, sizeof(name), "titan_sidequest_pickup_%d", slot);
	float at[3];
	at[0] = spot[0];
	at[1] = spot[1];
	at[2] = spot[2] + 16.0;
	int glow;
	int ref = SideQuestPickups_Prop(s_sSqPickupModel, name, at, GetRandomFloat(0.0, 360.0), glow, true);
	if (ref == INVALID_ENT_REFERENCE)
	{
		s_bSqPickupOut[slot] = false;
		return false;
	}
	s_iSqPickup[slot] = ref;
	s_iSqPickupGlow[slot] = glow;
	SideQuestPickups_Copy(s_flSqPickupAt[slot], spot);
	s_bSqPickupOut[slot] = true;
	return true;
}

/** Pickups still out. */
int SideQuestPickups_Live()
{
	int live = 0;
	for (int slot = 0; slot < s_iSqPickupSlots; slot++)
	{
		if (s_bSqPickupOut[slot])
		{
			live++;
		}
	}
	return live;
}

/** Sets when each pickup next acts: `first` seconds from now, `stagger` apart. */
void SideQuestPickups_Schedule(float first, float stagger)
{
	for (int slot = 0; slot < SQ_PICKUP_MAX; slot++)
	{
		s_flSqPickupNext[slot] = GetGameTime() + first + stagger * float(slot);
	}
}

/**
 * Gold rush: one taken pickup whose time came back at a new spot (one a tick,
 * a spot search is a script call). Duck hunt: one pickup still out whose
 * time came hops to a new spot, with a quack where it was and where it lands.
 */
void SideQuestPickups_Due(bool hop, float hopEvery = 0.0)
{
	float now = GetGameTime();
	for (int slot = 0; slot < s_iSqPickupSlots; slot++)
	{
		if (s_bSqPickupOut[slot] != hop || s_flSqPickupNext[slot] > now || (!hop && s_flSqPickupRespawn <= 0.0))
		{
			continue;
		}
		float spot[3];
		if (!SideQuestPickups_OneSpot(spot))
		{
			s_flSqPickupNext[slot] = now + 2.0;
			return;
		}
		if (hop)
		{
			EmitAmbientSound(SQ_DUCK_QUACK, s_flSqPickupAt[slot]);
			SideQuestPickups_Take(slot);
			s_flSqPickupNext[slot] = now + hopEvery;
		}
		if (!SideQuestPickups_Place(slot, spot))
		{
			s_flSqPickupNext[slot] = now + 2.0; // short of edicts: a bar is tried again, a duck is gone
		}
		else if (hop)
		{
			EmitAmbientSound(SQ_DUCK_QUACK, spot);
		}
		return;
	}
}

/** The pickup in `slot` goes (taken, hopped or the end). */
static void SideQuestPickups_Take(int slot)
{
	SideQuestPickups_Kill(s_iSqPickupGlow[slot]);
	SideQuestPickups_Kill(s_iSqPickup[slot]);
	s_bSqPickupOut[slot] = false;
	SideQuestHud_Hide(SQ_ANNOTATION_ID + 10 + slot);
}

static bool SideQuestPickups_CanTake(int client)
{
	if (!IsClientInGame(client) || g_bSqBot[client] || !IsPlayerAlive(client))
	{
		return false;
	}
	int team = GetClientTeam(client);
	return team == SQ_TEAM_RED || team == SQ_TEAM_BLU;
}

/** Fast tick: the first player in reach of a pickup takes it for the team. */
static void SideQuestPickups_Fast()
{
	float pos[3];
	for (int slot = 0; slot < s_iSqPickupSlots; slot++)
	{
		int prop = s_bSqPickupOut[slot] ? EntRefToEntIndex(s_iSqPickup[slot]) : INVALID_ENT_REFERENCE;
		if (prop == INVALID_ENT_REFERENCE)
		{
			s_bSqPickupOut[slot] = false;
			continue;
		}
		for (int client = 1; client <= MaxClients; client++)
		{
			if (!SideQuestPickups_CanTake(client))
			{
				continue;
			}
			GetClientAbsOrigin(client, pos);
			if (!SideQuest_InReach(pos, s_flSqPickupAt[slot], SQ_PICKUP_REACH, SQ_PICKUP_HEIGHT))
			{
				continue;
			}
			g_flSqRaceScore[GetClientTeam(client)] += 1.0;
			g_bSqContributor[client] = true;
			EmitAmbientSound(s_sSqPickupSound, s_flSqPickupAt[slot]);
			SideQuestPickups_Take(slot);
			s_flSqPickupNext[slot] = GetGameTime() + s_flSqPickupRespawn;
			break;
		}
	}
}

/** Markers over the pickups still out, refreshed every 2 s. */
void SideQuestPickups_Markers(const char[] label)
{
	for (int slot = 0; slot < s_iSqPickupSlots; slot++)
	{
		if (s_bSqPickupOut[slot])
		{
			SideQuestHud_Mark(SQ_ANNOTATION_ID + 10 + slot, 0, s_flSqPickupAt[slot], label);
		}
	}
}

static void SideQuestPickups_RemovePickups()
{
	for (int slot = 0; slot < SQ_PICKUP_MAX; slot++)
	{
		SideQuestPickups_Kill(s_iSqPickupGlow[slot]);
		SideQuestPickups_Kill(s_iSqPickup[slot]);
		s_bSqPickupOut[slot] = false;
	}
	s_iSqPickupSlots = 0;
}

/** Every end (won, failed, round end, map end, stop, unload): all of it goes. */
void SideQuestPickups_RemoveAll()
{
	SideQuestPickups_RemovePickups();
	SideQuestHeist_Remove();
	SideQuestCart_Remove();
}
