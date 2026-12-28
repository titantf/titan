// titan-consumables: zombies that fight for a player's team.
//  - Zombie Horde Egg (titantf/titan#887): 3 to 5 zombies rise at the user's
//    feet for a minute. One horde per player at a time and a server cooldown
//    (titan_consumables_zombiehorde_cooldown).
//  - Grave Surprise (titantf/titan#1252): armed and consumed by nextdeath.sp at
//    its owner's next death that counts, then GRAVE_COUNT zombies rise where they died, or at the
//    nearest safe spot when that place is a pit, a spawn room or out of reach.
//
// The zombies are the ones of sm_spawnhorde (titan-seasonal/horde.sp, optional
// natives): stock tf_zombie skeletons dressed as undead mercenaries, ghosts
// and now and then a robot. They walk on the map's navigation mesh and attack
// the other team; the owner's team cannot hurt them. At most
// titan_consumables_zombies_max of them live on a server (both items
// together). All go at the end of the round or wave, with the map and with
// this plugin; a player's go when they leave. Normal modes and MvM
// (Slots_ModeAllows).

#define ZOMBIES_HORDES 10       // hordes at a time (3 zombies or more each)
#define ZOMBIES_PER_HORDE 5
#define ZOMBIEEGG_MIN 3
#define ZOMBIEEGG_LIFE 60.0
#define GRAVE_COUNT 3
#define GRAVE_LIFE 30.0
#define GRAVE_SPOTS 8           // safe spots looked at; the nearest is used
#define GRAVE_EARSHOT 1500.0    // who reads the chat line
#define ZOMBIES_HEALTH 300      // as sm_spawnhorde; more on the x10 to x1000 servers
#define ZOMBIES_EDICTS 3        // a skeleton and the two models it wears
#define ZOMBIES_SNAP 384.0      // nav area search radius around the spot
#define ZOMBIES_EGG_NAME "Zombie Horde Egg"
#define ZOMBIES_GRAVE_NAME "Grave Surprise"
#define ZOMBIES_RISE "eyeboss_tp_vortex"
#define ZOMBIES_PUFF "ghost_appearation"
#define ZOMBIES_SOUND "misc/halloween/spell_skeleton_horde_rise.wav"

enum struct ZombieHorde
{
	int owner;                   // userid
	bool grave;                  // of a Grave Surprise, else of an egg
	int count;                   // raised (0 = free slot)
	int refs[ZOMBIES_PER_HORDE];
	float endsAt;                // GetGameTime()
}

static const char s_sZombieLooks[][] = { "merc", "ghost", "robot" }; // TitanSeasonal_SpawnZombie
static ZombieHorde s_Hordes[ZOMBIES_HORDES];
static bool s_bZombiesWatch; // the watch timer runs
static int s_iZombieEggAt;   // GetTime() of the last egg (0 = never)

void Zombies_Init()
{
	static const char over[][] = {
		"teamplay_round_win", "teamplay_round_stalemate", "teamplay_round_start", "mvm_wave_complete", "mvm_wave_failed"
	};
	for (int i = 0; i < sizeof(over); i++)
	{
		HookEventEx(over[i], Zombies_OnRoundOver, EventHookMode_PostNoCopy);
	}
}

/** Runs on every map start (Globals_OnMapStart). */
void Zombies_Precache()
{
	PrecacheSound(ZOMBIES_SOUND);
	Titan_PrecacheParticle(ZOMBIES_RISE);
	Titan_PrecacheParticle(ZOMBIES_PUFF);
}

/** Still fighting: a killed one may stay a while as its own remains (titan-seasonal/zombiedeath.sp). */
static bool Zombies_Lives(int ref)
{
	int zombie = EntRefToEntIndex(ref);
	return zombie > MaxClients && IsValidEntity(zombie) && GetEntProp(zombie, Prop_Data, "m_takedamage") != 0;
}

static int Zombies_LivingIn(int horde)
{
	int living = 0;
	for (int i = 0; i < s_Hordes[horde].count; i++)
	{
		if (Zombies_Lives(s_Hordes[horde].refs[i]))
		{
			living++;
		}
	}
	return living;
}

static int Zombies_Living()
{
	int living = 0;
	for (int h = 0; h < ZOMBIES_HORDES; h++)
	{
		living += Zombies_LivingIn(h);
	}
	return living;
}

/** The player still has zombies of this item out. */
static bool Zombies_HasHorde(int client, bool grave)
{
	for (int h = 0; h < ZOMBIES_HORDES; h++)
	{
		if (s_Hordes[h].owner == GetClientUserId(client) && s_Hordes[h].grave == grave && Zombies_LivingIn(h) > 0)
		{
			return true;
		}
	}
	return false;
}

static int Zombies_FreeHorde()
{
	for (int h = 0; h < ZOMBIES_HORDES; h++)
	{
		if (s_Hordes[h].count == 0)
		{
			return h;
		}
	}
	return -1;
}

/** Zombies can rise and walk on this server and map. */
static bool Zombies_MapOk(char[] reason, int maxlen)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanSeasonal_CanSpawnZombies") != FeatureStatus_Available
		|| GetFeatureStatus(FeatureType_Native, "TitanSeasonal_SpawnZombie") != FeatureStatus_Available
		|| !TitanSeasonal_CanSpawnZombies() || !Gamemode_IsNormalMode() || Gamemode_IsDodgeball())
	{
		strcopy(reason, maxlen, "this server has no zombies right now");
		return false;
	}
	if (!Horsemann_HasNav())
	{
		strcopy(reason, maxlen, "they cannot walk on this map");
		return false;
	}
	return true;
}

/** Room for `count` more zombies on this server. */
static bool Zombies_Room(int count, char[] reason, int maxlen)
{
	if (Zombies_FreeHorde() == -1 || Zombies_Living() + count > g_cvZombiesMax.IntValue)
	{
		strcopy(reason, maxlen, "too many zombies are out already");
		return false;
	}
	if (!Titan_EntityRoom(TITAN_ENTITY_RESERVE + count * ZOMBIES_EDICTS))
	{
		strcopy(reason, maxlen, "the server is too full right now");
		return false;
	}
	return true;
}

/** Safe walkable ground at `at`; false with the reason. */
static bool Zombies_Spot(const float at[3], float spot[3], char[] reason, int maxlen)
{
	float ground[3];
	if (!Horsemann_Ground(at, ground))
	{
		strcopy(reason, maxlen, "there is no ground there");
		return false;
	}
	if (!TitanSpots_Snap(ground, ZOMBIES_SNAP, spot, reason, maxlen)
		|| !TitanSpots_PointOk(spot, "zombies", reason, maxlen, false))
	{
		return false;
	}
	if (!Horsemann_Fits(spot))
	{
		strcopy(reason, maxlen, "there is no room there");
		return false;
	}
	return true;
}

/** The same at the place of a death, else the nearest safe spot of the map. */
static bool Zombies_GraveSpot(const float at[3], float spot[3], char[] reason, int maxlen)
{
	if (Zombies_Spot(at, spot, reason, maxlen))
	{
		return true;
	}
	TitanSpotOptions opt;
	opt.Init();
	opt.count = GRAVE_SPOTS;
	opt.minSpacing = 256.0;
	opt.playerClear = 0.0;
	opt.objectiveClear = 0.0;
	opt.side = TitanSpotSide_Any;
	opt.remember = false;
	float spots[GRAVE_SPOTS][3];
	TitanSpotSource sources[GRAVE_SPOTS];
	int found = TitanSpots_Find(spots, sources, opt);
	float best = -1.0;
	for (int i = 0; i < found; i++)
	{
		float away = GetVectorDistance(at, spots[i]);
		if (best < 0.0 || away < best)
		{
			best = away;
			spot = spots[i];
		}
	}
	return found > 0;
}

/** `count` zombies at `spot` that fight for `team`; the number that rose. */
static int Zombies_Raise(int client, int team, const float spot[3], int count, float life, bool grave)
{
	int slot = Zombies_FreeHorde();
	if (slot == -1)
	{
		return 0;
	}
	int health = ZOMBIES_HEALTH + RoundFloat(float(ZOMBIES_HEALTH) * World_HealthMultiplierBonus());
	ZombieHorde horde;
	horde.owner = GetClientUserId(client);
	horde.grave = grave;
	horde.endsAt = GetGameTime() + life;
	for (int i = 0; i < count && i < ZOMBIES_PER_HORDE; i++)
	{
		int roll = GetRandomInt(1, 100);
		// They leave on their own a little later, should this plugin be gone by then.
		int zombie = TitanSeasonal_SpawnZombie(s_sZombieLooks[roll <= 70 ? 0 : (roll <= 95 ? 1 : 2)], spot, team, health, life + 3.0);
		if (zombie > MaxClients)
		{
			horde.refs[horde.count++] = EntIndexToEntRef(zombie);
		}
	}
	if (horde.count == 0)
	{
		return 0;
	}
	s_Hordes[slot] = horde;
	if (!s_bZombiesWatch)
	{
		s_bZombiesWatch = true;
		CreateTimer(1.0, Timer_ZombiesWatch, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	float at[3];
	at = spot;
	at[2] += 40.0;
	Cons_Particle(at, ZOMBIES_RISE, 3.0);
	EmitSoundToAll(ZOMBIES_SOUND, SOUND_FROM_WORLD, SNDCHAN_AUTO, SNDLEVEL_RAIDSIREN, _, _, _, _, at);
	LogMessage("%s: %L raised %d zombies on team %d at %.0f %.0f %.0f (%d health, %.0f s, %d living on the server)",
		grave ? ZOMBIES_GRAVE_NAME : ZOMBIES_EGG_NAME, client, horde.count, team, spot[0], spot[1], spot[2], health, life, Zombies_Living());
	return horde.count;
}

/** A horde is over: the living ones vanish in a puff and its slot is free again. */
static void Zombies_End(int horde, const char[] why)
{
	int count = s_Hordes[horde].count;
	if (count == 0)
	{
		return;
	}
	int gone = 0;
	for (int i = 0; i < count; i++)
	{
		if (!Zombies_Lives(s_Hordes[horde].refs[i]))
		{
			continue;
		}
		int zombie = EntRefToEntIndex(s_Hordes[horde].refs[i]);
		float pos[3];
		GetEntPropVector(zombie, Prop_Data, "m_vecAbsOrigin", pos);
		Cons_Particle(pos, ZOMBIES_PUFF, 3.0);
		RemoveEntity(zombie);
		gone++;
	}
	s_Hordes[horde].count = 0;
	LogMessage("%s: the zombies of userid %d are gone (%s): %d of %d were still up",
		s_Hordes[horde].grave ? ZOMBIES_GRAVE_NAME : ZOMBIES_EGG_NAME, s_Hordes[horde].owner, why, gone, count);
}

static void Zombies_EndAll(const char[] why)
{
	for (int h = 0; h < ZOMBIES_HORDES; h++)
	{
		Zombies_End(h, why);
	}
}

public Action Timer_ZombiesWatch(Handle timer)
{
	bool any = false;
	for (int h = 0; h < ZOMBIES_HORDES; h++)
	{
		if (s_Hordes[h].count == 0)
		{
			continue;
		}
		if (Zombies_LivingIn(h) == 0)
		{
			Zombies_End(h, "all killed");
		}
		else if (GetGameTime() >= s_Hordes[h].endsAt)
		{
			Zombies_End(h, "time is up");
		}
		else
		{
			any = true;
		}
	}
	s_bZombiesWatch = any;
	return any ? Plugin_Continue : Plugin_Stop;
}

public void Zombies_OnRoundOver(Event event, const char[] name, bool dontBroadcast)
{
	Zombies_EndAll(name);
}

/** The player left: their zombies go too. */
void Zombies_ResetClient(int client)
{
	int userid = GetClientUserId(client);
	for (int h = 0; h < ZOMBIES_HORDES; h++)
	{
		if (s_Hordes[h].owner == userid)
		{
			Zombies_End(h, "the owner left");
		}
	}
}

/** The map takes the zombies and the watch timer with it. */
void Zombies_OnMapEnd()
{
	for (int h = 0; h < ZOMBIES_HORDES; h++)
	{
		if (s_Hordes[h].count > 0)
		{
			LogMessage("%s: the zombies of userid %d are gone (map end)",
				s_Hordes[h].grave ? ZOMBIES_GRAVE_NAME : ZOMBIES_EGG_NAME, s_Hordes[h].owner);
		}
		s_Hordes[h].count = 0;
	}
	s_bZombiesWatch = false;
}

void Zombies_OnPluginEnd()
{
	Zombies_EndAll("plugin unloaded");
}

/** Refusals before the consume: the Zombie Horde Egg is not spent. */
bool Zombies_CheckUsable(int client)
{
	float at[3], spot[3];
	char reason[96];
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive to use this. The item was not consumed.");
		return false;
	}
	if (Zombies_HasHorde(client, false))
	{
		Titan_PrintPlain(client, "\x07FF4040Your last zombie horde is still out. The item was not consumed.");
		return false;
	}
	int left = Cons_CooldownLeft(s_iZombieEggAt, g_cvZombieEggCooldown);
	if (left > 0)
	{
		Cons_PrintCooldown(client, ZOMBIES_EGG_NAME, left);
		return false;
	}
	GetClientAbsOrigin(client, at);
	if (!Zombies_MapOk(reason, sizeof(reason)) || !Zombies_Room(ZOMBIEEGG_MIN, reason, sizeof(reason))
		|| !Zombies_Spot(at, spot, reason, sizeof(reason)))
	{
		Titan_PrintPlain(client, "\x07FF4040The zombies cannot rise: %s. The item was not consumed.", reason);
		return false;
	}
	return true;
}

/** Applied consume of a Zombie Horde Egg: the horde rises. False = refund. */
bool Zombies_Apply(int client)
{
	float at[3], spot[3];
	char reason[96];
	if (!IsPlayerAlive(client) || GetClientTeam(client) < 2 || Zombies_HasHorde(client, false) || Cons_CooldownLeft(s_iZombieEggAt, g_cvZombieEggCooldown) > 0)
	{
		return false;
	}
	GetClientAbsOrigin(client, at);
	if (!Zombies_MapOk(reason, sizeof(reason)) || !Zombies_Room(ZOMBIEEGG_MIN, reason, sizeof(reason))
		|| !Zombies_Spot(at, spot, reason, sizeof(reason)))
	{
		LogMessage("%s: %L refunded (%s)", ZOMBIES_EGG_NAME, client, reason);
		return false;
	}
	int count = GetRandomInt(ZOMBIEEGG_MIN, ZOMBIES_PER_HORDE);
	while (count > ZOMBIEEGG_MIN && !Zombies_Room(count, reason, sizeof(reason)))
	{
		count--;
	}
	int raised = Zombies_Raise(client, GetClientTeam(client), spot, count, ZOMBIEEGG_LIFE, false);
	if (raised == 0)
	{
		LogMessage("%s: %L refunded (no zombie could be made)", ZOMBIES_EGG_NAME, client);
		return false;
	}
	s_iZombieEggAt = GetTime();
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s cracked open a \x07921B54Zombie Horde Egg\x01: %d zombie%s for %s!", name, raised,
		raised == 1 ? " fights" : "s fight", GetClientTeam(client) == view_as<int>(TFTeam_Red) ? "\x07FF4040RED\x01" : "\x0799CCFFBLU\x01");
	return true;
}

/* ------------------- Grave Surprise, called by nextdeath.sp ------------------ */

/** Refusals before it is armed: nothing is held back. */
bool Zombies_GraveUsable(int client)
{
	char reason[96];
	if (Zombies_HasHorde(client, true))
	{
		Titan_PrintPlain(client, "\x07FF4040The zombies of your last Grave Surprise are still out. The item was not consumed.");
		return false;
	}
	if (!Zombies_MapOk(reason, sizeof(reason)))
	{
		Titan_PrintPlain(client, "\x07FF4040The zombies cannot rise: %s. The item was not consumed.", reason);
		return false;
	}
	return true;
}

/** Zombies can rise for a death at `at`, at `spot`. False with the reason: it stays armed. */
bool Zombies_GraveAllowed(const float at[3], float spot[3], char[] reason, int maxlen)
{
	return Zombies_MapOk(reason, maxlen) && Zombies_Room(GRAVE_COUNT, reason, maxlen)
		&& Zombies_GraveSpot(at, spot, reason, maxlen);
}

/** The server confirmed the consume of a death at `at`. False = refund. */
bool Zombies_RaiseGrave(int client, const float at[3], int team)
{
	float spot[3];
	char reason[96] = "the round is over";
	if (!NextDeath_RoundCounts() || !Zombies_GraveAllowed(at, spot, reason, sizeof(reason)))
	{
		LogMessage("%s: %L refunded (%s)", ZOMBIES_GRAVE_NAME, client, reason);
		return false;
	}
	if (Zombies_Raise(client, team, spot, GRAVE_COUNT, GRAVE_LIFE, true) == 0)
	{
		LogMessage("%s: %L refunded (no zombie could be made)", ZOMBIES_GRAVE_NAME, client);
		return false;
	}
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Cons_IsHuman(i))
		{
			continue;
		}
		float eye[3];
		GetClientEyePosition(i, eye);
		if (i == client || GetVectorDistance(eye, spot) <= GRAVE_EARSHOT)
		{
			Titan_PrintPlain(i, "%s left a \x07AC00E6Grave Surprise\x01: zombies rise for revenge!", name);
		}
	}
	return true;
}
