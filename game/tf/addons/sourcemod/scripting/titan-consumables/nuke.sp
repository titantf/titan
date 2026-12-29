// titan-consumables: the nuke (legacy consumable/nuke.sp).
//
// The legacy nuke detonated an ownerless tf_generic_bomb and hurt everyone in
// range with self-inflicted radiation, so every death was "suicide with world"
// (never credited) and on x1000 the
// blast was soaked by blast immunity and the 25000 health bonus. Here every
// hit is SDKHooks_TakeDamage(victim, nuke, launcher): the launcher is the
// attacker, the nuke entity the inflictor, the damage is not blast (no blast
// resistance applies) and is sized to the victim's health. It spares
// the launcher and teammates, but not a neutral boss on their side. It does not
// ask mp_friendlyfire: titan-legends turns that on while a neutral boss is out,
// and these hits bypass the damage hook that keeps teammates safe then.
// An ubercharge still blocks it. The kill feed shows NUKE_KILLICON.
// TitanConsumables_LaunchNuke lets another plugin launch one (a legend's
// signature skill, #867); with `everyone` it hits both teams but the
// launcher. TF2 drops a hit between teammates, so a teammate is hit by the
// world and the kill feed still credits the launcher (the nuke's owner).
// An Armageddon (#267, armageddon.sp) is the same nuke with a blast that has
// no radius and with a larger fallout.

#define SOUND_NUKE_LAUNCH "misc/doomsday_missile_launch.wav"
#define SOUND_NUKE_EXPLODE "misc/doomsday_missile_explosion.wav"
#define NUKE_DELAY 6.1
/** Seconds between two nukes while an Armageddon event (#392) gives every player one: the last one is over by then. */
#define NUKE_ARMAGEDDON_COOLDOWN 20
#define NUKE_RADIUS 1200.0
#define NUKE_RADIATION_TICK 0.2
#define NUKE_RADIATION_TICKS 18
#define NUKE_RADIATION_DAMAGE 10.0
#define ARMAGEDDON_FALLOUT_RADIUS 2400.0
#define ARMAGEDDON_FALLOUT_TICKS 50
#define ARMAGEDDON_FALLOUT_DAMAGE 20.0
#define NUKE_WHOLE_MAP 0.0 // a blast radius without a limit
#define NUKE_MIN_DAMAGE 1000000.0
#define NUKE_KILLICON "ullapool_caber_explosion"
#define NUKE_LOG_NAME "nuke"
#define NUKE_TARGETNAME "titan_nuke"
#define NUKE_DAMAGE_TYPE (DMG_GENERIC | DMG_ALWAYSGIB | DMG_PREVENT_PHYSICS_FORCE)
#define NUKE_RADIATION_TYPE (DMG_RADIATION | DMG_PREVENT_PHYSICS_FORCE)

// What the blast hits besides players: buildings and the map's non-player enemies.
static const char s_sNukeTargets[][] = {
	"obj_sentrygun", "obj_dispenser", "obj_teleporter",
	"tank_boss", "headless_hatman", "eyeball_boss", "merasmus", "tf_zombie"
};

static int s_iLastNukeAt; // GetTime() of the last launch on this server (#121)

void Nuke_Init()
{
	HookEvent("player_death", Nuke_OnPlayerDeathPre, EventHookMode_Pre);
}

void Nuke_Precache()
{
	PrecacheSound(SOUND_NUKE_LAUNCH, true);
	PrecacheSound(SOUND_NUKE_EXPLODE, true);
}

/** The wait between two nukes: titan_consumables_nuke_cooldown, at most NUKE_ARMAGEDDON_COOLDOWN during an Armageddon event. */
static int Nuke_Cooldown()
{
	int cooldown = g_cvNukeCooldown.IntValue;
	if (cooldown > NUKE_ARMAGEDDON_COOLDOWN
		&& GetFeatureStatus(FeatureType_Native, "TitanSeasonal_EffectPercent") == FeatureStatus_Available
		&& TitanSeasonal_EffectPercent("armageddon") > 0)
	{
		return NUKE_ARMAGEDDON_COOLDOWN;
	}
	return cooldown;
}

/** Seconds until the next nuke may launch on this server; 0 = ready. */
int Nuke_CooldownLeft()
{
	if (s_iLastNukeAt == 0)
	{
		return 0;
	}
	int left = s_iLastNukeAt + Nuke_Cooldown() - GetTime();
	return left > 0 ? left : 0;
}

/** Tell `client` the nuke is cooling down (the item is not consumed). */
void Nuke_PrintCooldown(int client)
{
	int left = Nuke_CooldownLeft();
	if (left >= 60)
	{
		int minutes = (left + 59) / 60;
		Titan_PrintPlain(client, "\x07FF4040A nuke was launched recently. The next one is ready in %d minute%s. The item was not consumed.",
			minutes, minutes == 1 ? "" : "s");
	}
	else
	{
		Titan_PrintPlain(client, "\x07FF4040A nuke was launched recently. The next one is ready in %d second%s. The item was not consumed.",
			left, left == 1 ? "" : "s");
	}
}

/** Mark the aimed point, detonate 6.1 s later, radiation for 3.6 s (legacy nuke.sp). */
bool World_Nuke(int client, bool armageddon = false)
{
	if (Nuke_CooldownLeft() > 0)
	{
		Nuke_PrintCooldown(client); // another nuke landed while this consume was in flight: refunded
		return false;
	}
	float pos[3];
	if (!Cons_AimPoint(client, pos))
	{
		Titan_PrintToChat(client, "This is not a valid spawn point.");
		return false;
	}
	if (armageddon && !Armageddon_CheckUsable(client))
	{
		return false; // left the team while the consume was in flight
	}
	Nuke_Launch(client, pos, false, armageddon);
	Nuke_MarkLaunched();
	return true;
}

/** Start this server's nuke cooldown now (a Nuke, an Armageddon or a Dud Nuke, dud.sp: shared by all). */
void Nuke_MarkLaunched()
{
	s_iLastNukeAt = GetTime();
}

/**
 * The warning of a nuke at `pos`: centre text, shake, siren and the marker
 * (also the Dud Nuke's, dud.sp). It lands NUKE_DELAY seconds later.
 */
void Nuke_Warn(int client, const float pos[3], bool armageddon = false)
{
	PrintCenterTextAll(armageddon ? "%N has launched ARMAGEDDON" : "%N has launched a nuke", client);
	World_Shaker(pos, "16", "20");
	EmitSoundToAll(SOUND_NUKE_LAUNCH);
	Cons_Particle(pos, "ping_circle", 5.0);
	Cons_Particle(pos, "smoke_marker", 5.0);
}

/** Launch a nuke of `client` at `pos` (also the live-test entry point); `everyone`: teammates too. */
void Nuke_Launch(int client, const float pos[3], bool everyone = false, bool armageddon = false)
{
	Nuke_Warn(client, pos, armageddon);
	if (armageddon)
	{
		Armageddon_Announce(client);
	}
	DataPack pack;
	CreateDataTimer(NUKE_DELAY, Timer_NukeHits, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteFloat(pos[0]);
	pack.WriteFloat(pos[1]);
	pack.WriteFloat(pos[2]);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(GetClientTeam(client));
	pack.WriteCell(everyone);
	pack.WriteCell(armageddon);
}

/** native bool TitanConsumables_LaunchNuke(int client, const float pos[3], bool everyone) */
public any Native_LaunchNuke(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return false;
	}
	float pos[3];
	GetNativeArray(2, pos, sizeof(pos));
	Nuke_Launch(client, pos, GetNativeCell(3));
	return true;
}

/** The inflictor of every nuke hit: an inert tf_generic_bomb owned by the launcher. */
static int Nuke_CreateInflictor(const float pos[3], int attacker, int team, int ticks)
{
	int nuke = CreateEntityByName("tf_generic_bomb");
	if (nuke == -1)
	{
		return -1;
	}
	DispatchKeyValueVector(nuke, "origin", pos);
	DispatchKeyValue(nuke, "health", "1");
	DispatchKeyValue(nuke, "targetname", NUKE_TARGETNAME);
	DispatchSpawn(nuke);
	SetEntProp(nuke, Prop_Data, "m_takedamage", 0);
	SetEntProp(nuke, Prop_Send, "m_iTeamNum", team);
	if (attacker > 0)
	{
		SetEntPropEnt(nuke, Prop_Send, "m_hOwnerEntity", attacker);
	}
	Cons_KillLater(nuke, NUKE_RADIATION_TICK * float(ticks) + 2.0);
	return nuke;
}

/** True when the nuke of `team` (launched by `attacker`) may hurt `victim`: never a player in a Showdown (#4605). */
static bool Nuke_CanHit(int victim, int attacker, int team, bool everyone)
{
	if (victim == attacker || ShowGuard_Side(victim) != -1)
	{
		return false;
	}
	int victimTeam = GetEntProp(victim, Prop_Send, "m_iTeamNum");
	return everyone || victimTeam != team || Nuke_IsNeutral(victim);
}

/** A neutral legend, a guest robot or a player boss: everyone's enemy, whatever team it is on now. */
static bool Nuke_IsNeutral(int client)
{
	return GetFeatureStatus(FeatureType_Native, "TitanLegends_IsNeutral") == FeatureStatus_Available
		&& TitanLegends_IsNeutral(client);
}

/** Who hits `victim`: the launcher, or the world for a teammate (TF2 drops that hit otherwise). */
static int Nuke_HitBy(int victim, int attacker, int team)
{
	return GetEntProp(victim, Prop_Send, "m_iTeamNum") == team ? 0 : attacker;
}

/** `target` is within `radius` of `pos` (NUKE_WHOLE_MAP: always). */
static bool Nuke_Reaches(const float pos[3], const float target[3], float radius)
{
	return radius == NUKE_WHOLE_MAP || GetVectorDistance(pos, target) <= radius;
}

/**
 * Hit every player, building and boss of another team within the radius.
 * `radiation`: the damage of one tick of the fallout (players only), 0.0 = the blast.
 */
static int Nuke_Blast(const float pos[3], int nuke, int attacker, int team, bool everyone, float radius, float radiation = 0.0)
{
	int hits = 0;
	float target[3];
	int inflictor = nuke != -1 ? nuke : 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || !IsPlayerAlive(i) || !Nuke_CanHit(i, attacker, team, everyone))
		{
			continue;
		}
		GetClientAbsOrigin(i, target);
		if (!Nuke_Reaches(pos, target, radius))
		{
			continue;
		}
		int by = Nuke_HitBy(i, attacker, team);
		if (radiation > 0.0)
		{
			SDKHooks_TakeDamage(i, inflictor, by, radiation, NUKE_RADIATION_TYPE, _, _, pos);
		}
		else
		{
			float damage = float(GetClientHealth(i)) * 10.0;
			SDKHooks_TakeDamage(i, inflictor, by, damage > NUKE_MIN_DAMAGE ? damage : NUKE_MIN_DAMAGE,
				NUKE_DAMAGE_TYPE, _, _, pos);
		}
		hits++;
	}
	if (radiation <= 0.0)
	{
		for (int i = 0; i < sizeof(s_sNukeTargets); i++)
		{
			hits += Nuke_BlastEntities(pos, inflictor, attacker, team, everyone, radius, s_sNukeTargets[i]);
		}
	}
	return hits;
}

static int Nuke_BlastEntities(const float pos[3], int inflictor, int attacker, int team, bool everyone,
	float radius, const char[] classname)
{
	int hits = 0;
	float target[3];
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, classname)) != -1)
	{
		bool friendly = GetEntProp(entity, Prop_Send, "m_iTeamNum") == team;
		if (friendly && !everyone)
		{
			continue;
		}
		GetEntPropVector(entity, Prop_Send, "m_vecOrigin", target);
		if (Nuke_Reaches(pos, target, radius))
		{
			SDKHooks_TakeDamage(entity, inflictor, friendly ? 0 : attacker, NUKE_MIN_DAMAGE, NUKE_DAMAGE_TYPE, _, _, pos);
			hits++;
		}
	}
	return hits;
}

/** The looks of one explosion on the ground at `ground`. */
void Nuke_Explode(const float ground[3])
{
	float smoke[3], flash[3], column[3];
	smoke = ground;
	flash = ground;
	column = ground;
	smoke[2] += 6.0;
	flash[2] += 236.0;
	column[2] += 1652.0;
	Cons_Particle(smoke, "base_destroyed_smoke_doomsday", 30.0);
	Cons_Particle(flash, "flash_doomsday", 10.0);
	Cons_Particle(column, "dooms_nuke_collumn", 30.0);
}

public Action Timer_NukeHits(Handle timer, DataPack pack)
{
	pack.Reset();
	float pos[3];
	pos[0] = pack.ReadFloat();
	pos[1] = pack.ReadFloat();
	pos[2] = pack.ReadFloat();
	int userid = pack.ReadCell();
	int team = pack.ReadCell();
	bool everyone = pack.ReadCell();
	bool armageddon = pack.ReadCell();
	int attacker = GetClientOfUserId(userid); // 0 when the launcher left: the world is credited
	int ticks = armageddon ? ARMAGEDDON_FALLOUT_TICKS : NUKE_RADIATION_TICKS;

	EmitSoundToAll(SOUND_NUKE_EXPLODE);
	Nuke_Explode(pos);
	if (armageddon)
	{
		Armageddon_Explosions(pos);
	}
	pos[2] += 6.0;
	World_Shaker(pos, "50", "50");

	int nuke = Nuke_CreateInflictor(pos, attacker, team, ticks);
	int hits = Nuke_Blast(pos, nuke, attacker, team, everyone, armageddon ? NUKE_WHOLE_MAP : NUKE_RADIUS);
	if (armageddon)
	{
		LogMessage("Armageddon: hit %d targets", hits);
	}

	DataPack radiation;
	CreateDataTimer(NUKE_RADIATION_TICK, Timer_NukeRadiation, radiation, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	radiation.WriteFloat(pos[0]);
	radiation.WriteFloat(pos[1]);
	radiation.WriteFloat(pos[2]);
	radiation.WriteCell(userid);
	radiation.WriteCell(team);
	radiation.WriteCell(everyone);
	radiation.WriteCell(armageddon);
	radiation.WriteCell(nuke != -1 ? EntIndexToEntRef(nuke) : INVALID_ENT_REFERENCE);
	radiation.WriteCell(ticks);
	return Plugin_Stop;
}

public Action Timer_NukeRadiation(Handle timer, DataPack pack)
{
	pack.Reset();
	float pos[3];
	pos[0] = pack.ReadFloat();
	pos[1] = pack.ReadFloat();
	pos[2] = pack.ReadFloat();
	int attacker = GetClientOfUserId(pack.ReadCell());
	int team = pack.ReadCell();
	bool everyone = pack.ReadCell();
	bool armageddon = pack.ReadCell();
	int nuke = EntRefToEntIndex(pack.ReadCell());
	DataPackPos repeatsAt = pack.Position;
	int repeats = pack.ReadCell();
	if (repeats <= 0)
	{
		return Plugin_Stop;
	}
	Nuke_Blast(pos, nuke, attacker, team, everyone, armageddon ? ARMAGEDDON_FALLOUT_RADIUS : NUKE_RADIUS,
		armageddon ? ARMAGEDDON_FALLOUT_DAMAGE : NUKE_RADIATION_DAMAGE);
	pack.Position = repeatsAt;
	pack.WriteCell(repeats - 1);
	return Plugin_Continue;
}

/** Kill feed: a nuke kill reads "<launcher> [nuke icon] <victim>", logged as "nuke". */
public Action Nuke_OnPlayerDeathPre(Event event, const char[] name, bool dontBroadcast)
{
	int inflictor = event.GetInt("inflictor_entindex");
	if (inflictor <= MaxClients || !IsValidEntity(inflictor))
	{
		return Plugin_Continue;
	}
	char targetname[32];
	GetEntPropString(inflictor, Prop_Data, "m_iName", targetname, sizeof(targetname));
	if (!StrEqual(targetname, NUKE_TARGETNAME))
	{
		return Plugin_Continue;
	}
	int owner = GetEntPropEnt(inflictor, Prop_Send, "m_hOwnerEntity");
	if (event.GetInt("attacker") == 0 && owner >= 1 && owner <= MaxClients && IsClientInGame(owner))
	{
		event.SetInt("attacker", GetClientUserId(owner)); // a teammate, hit by the world
	}
	event.SetString("weapon", NUKE_KILLICON);
	event.SetString("weapon_logclassname", NUKE_LOG_NAME);
	return Plugin_Changed;
}
