// titan-seasonal: zombie hordes (legacy titan/event/halloween/zombie/function.sp).
// `sm_spawnhorde` (root) raises 5–12 skeletons dressed as mercenaries (60 %),
// ghosts (25 %), bosses (14 %) or robots (1 %) at a remembered player
// position after a short show; they die after 60 s. (The automatic horde
// timer was disabled in the legacy core.) Skeleton damage feeds the
// `npc_hurt` event and a kill progresses law `kill_skeleton`; zombiedeath.sp
// shows the death and zombieblood.sp the hits (#1512). The horde point
// is a portal (#1277): a purple summoning circle on the ground under
// MONOCULUS' vortex, stock particles precached at map start.
// The zombie items of titan-consumables (#887, #1252) raise the same zombies for
// a team through TitanSeasonal_SpawnZombie: they fight the other team, and their
// own team cannot hurt them.

#define MINPLAYERS_HORDE 6
#define HORDE_PORTAL_GROUND "utaunt_arcane_purple_parent" // the summoning circle on the ground
#define HORDE_PORTAL_VORTEX "eyeboss_death_vortex"        // the vortex over it while the horde wakes
#define HORDE_PORTAL_OPEN "eyeboss_tp_vortex"             // the burst as the horde comes through
#define HORDE_SOUND_RISE "misc/halloween/spell_skeleton_horde_rise.wav"
#define HORDE_SOUND_HELL "misc/halloween/gotohell.wav"
#define EF_BONEMERGE        (1 << 0)
#define EF_NOSHADOW         (1 << 4)
#define EF_NODRAW           (1 << 5)
#define EF_PARENT_ANIMATES  (1 << 9)

static const char g_sHordeSounds[][] =
{
	"vo/halloween_merasmus/sf14_merasmus_minigame_overtime_01.mp3",
	"vo/halloween_merasmus/sf14_merasmus_minigame_overtime_02.mp3",
	"vo/halloween_merasmus/sf14_merasmus_minigame_overtime_03.mp3",
	"vo/halloween_merasmus/sf14_merasmus_minigame_overtime_04.mp3",
	"vo/halloween_merasmus/sf14_merasmus_minigame_overtime_05.mp3",
	"vo/halloween_merasmus/sf14_merasmus_round_start_rare_04.mp3",
	"vo/halloween_merasmus/sf14_merasmus_round_start_short_03.mp3",
	"vo/halloween_merasmus/sf14_merasmus_round_start_short_05.mp3",
	"vo/halloween_merasmus/sf14_merasmus_round_start_short_08.mp3",
	"vo/halloween_merasmus/sf14_merasmus_round_start_short_09.mp3",
	"vo/halloween_merasmus/sf14_merasmus_round_start_short_10.mp3"
};

char g_sHordeMercs[][] =
{
	"models/player/scout.mdl", "models/player/sniper.mdl", "models/player/soldier.mdl", "models/player/demo.mdl",
	"models/player/medic.mdl", "models/player/heavy.mdl", "models/player/pyro.mdl", "models/player/spy.mdl",
	"models/player/engineer.mdl"
};

// The zombie skins of the merc models have see-through holes; these models
// (the Voodoo-Cursed Souls) are the flesh and bones that fill them. Same order.
static const char g_sHordeMercParts[][] =
{
	"models/player/items/scout/scout_zombie.mdl", "models/player/items/sniper/sniper_zombie.mdl",
	"models/player/items/soldier/soldier_zombie.mdl", "models/player/items/demo/demo_zombie.mdl",
	"models/player/items/medic/medic_zombie.mdl", "models/player/items/heavy/heavy_zombie.mdl",
	"models/player/items/pyro/pyro_zombie.mdl", "models/player/items/spy/spy_zombie.mdl",
	"models/player/items/engineer/engineer_zombie.mdl"
};

static const char g_sHordeBosses[][] =
{
	"models/bots/merasmus/merasmus.mdl", "models/bots/headless_hatman.mdl", "models/bots/demo/bot_sentry_buster.mdl",
	"models/props_halloween/ghost.mdl"
};

static const char g_sHordeRobots[][] =
{
	"models/bots/scout/bot_scout.mdl", "models/bots/soldier/bot_soldier.mdl", "models/bots/pyro/bot_pyro.mdl",
	"models/bots/demo/bot_demo.mdl", "models/bots/heavy/bot_heavy.mdl", "models/bots/engineer/bot_engineer.mdl",
	"models/bots/medic/bot_medic.mdl", "models/bots/sniper/bot_sniper.mdl", "models/bots/spy/bot_spy.mdl",
	"models/bots/scout_boss/bot_scout_boss.mdl", "models/bots/soldier_boss/bot_soldier_boss.mdl",
	"models/bots/pyro_boss/bot_pyro_boss.mdl", "models/bots/demo_boss/bot_demo_boss.mdl",
	"models/bots/heavy_boss/bot_heavy_boss.mdl"
};

float g_flHordePos[3];

void Horde_Init()
{
	RegAdminCmd("sm_spawnhorde", Command_SpawnHorde, ADMFLAG_CHEATS, "Raise a zombie horde where you stand");
}

void Horde_OnMapStart()
{
	PrecacheSound(HORDE_SOUND_RISE, true);
	PrecacheSound(HORDE_SOUND_HELL, true);
	Titan_PrecacheParticle(HORDE_PORTAL_GROUND);
	Titan_PrecacheParticle(HORDE_PORTAL_VORTEX);
	Titan_PrecacheParticle(HORDE_PORTAL_OPEN);
	if (Seasonal_IsNormalMode() || Seasonal_IsMvM())
	{
		CreateTimer(GetRandomFloat(30.0, 40.0), Timer_SaveHordePosition, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_SaveHordePosition(Handle timer)
{
	Seasonal_SaveSpot(g_flHordePos);
	return Plugin_Continue;
}

public Action Command_SpawnHorde(int client, int args)
{
	if (client == 0)
	{
		Seasonal_Reply(client, "This command can only be run by players.");
		return Plugin_Handled;
	}
	if (Seasonal_NoSpawnMode())
	{
		Seasonal_Reply(client, "A zombie horde cannot come in this mode.");
		return Plugin_Handled;
	}
	GetClientAbsOrigin(client, g_flHordePos);
	Horde_Start(true);
	LogAction(client, -1, "\"%L\" spawned a zombie horde", client);
	return Plugin_Handled;
}

void Horde_Start(bool ignorePlayers)
{
	if (Seasonal_NoSpawnMode())
	{
		return;
	}
	if (!ignorePlayers && !(Holiday_Active(Holiday_Halloween) && Seasonal_HumanCount() >= MINPLAYERS_HORDE))
	{
		return;
	}
	Seasonal_HudAll(173, 255, 47, "A ZOMBIE HORDE IS AWAKENING...!", false);
	ZombieRemains_HordeAnnounced();
	float ground[3];
	ground = g_flHordePos;
	ground[2] += 4.0;
	Titan_CreateParticleAt(HORDE_PORTAL_GROUND, ground, 12.0);
	g_flHordePos[2] += 75.0;
	Titan_CreateParticleAt(HORDE_PORTAL_VORTEX, g_flHordePos, 10.0);
	char sound[PLATFORM_MAX_PATH];
	strcopy(sound, sizeof(sound), g_sHordeSounds[GetRandomInt(0, sizeof(g_sHordeSounds) - 1)]);
	PrecacheSound(sound);
	EmitSoundToAll(sound);
	CreateTimer(2.5, Timer_HordeTeleport, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_HordeTeleport(Handle timer)
{
	EmitSoundToAll(HORDE_SOUND_HELL);
	CreateTimer(2.5, Timer_HordeSpawn, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public Action Timer_HordeSpawn(Handle timer)
{
	Titan_CreateParticleAt(HORDE_PORTAL_OPEN, g_flHordePos, 3.0);
	EmitSoundToAll(HORDE_SOUND_RISE);
	int type = GetRandomInt(1, 100);
	int count = GetRandomInt(5, 12);
	for (int i = 0; i < count; i++)
	{
		Horde_SpawnZombie(type, g_flHordePos);
	}
	ZombieRemains_HordeSpawned(count);
	return Plugin_Stop;
}

/** One zombie around the horde point; a point in a spawn room or out of reach (TitanSpots_PointOk, #1265) puts it on the horde point. `team` 2 or 3 = it fights for that team. Its skeleton, 0 = none. */
int Horde_SpawnZombie(int type, const float base[3], int team = 0, int health = 300, float life = HALLOWEEN_HORDE_MAX_LIFE)
{
	if (!Titan_CanSpawnEntity())
	{
		return 0;
	}
	float pos[3];
	char why[64];
	pos = base;
	pos[0] += GetRandomFloat(-100.0, 100.0);
	pos[1] += GetRandomFloat(-100.0, 100.0);
	if (!TitanSpots_PointOk(pos, "horde", why, sizeof(why), false))
	{
		pos = base;
	}
	pos[2] += GetRandomFloat(10.0, 50.0);
	int skeleton = CreateEntityByName("tf_zombie");
	if (skeleton <= MaxClients)
	{
		return 0;
	}
	TeleportEntity(skeleton, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(skeleton);
	SetEntProp(skeleton, Prop_Data, "m_iHealth", health);
	SetEntProp(skeleton, Prop_Data, "m_iMaxHealth", health);
	if (team >= 2)
	{
		SetEntProp(skeleton, Prop_Send, "m_iTeamNum", team);
	}
	int cls = GetRandomInt(0, sizeof(g_sHordeMercs) - 1);
	char model[PLATFORM_MAX_PATH];
	if (type <= 60)
	{
		strcopy(model, sizeof(model), g_sHordeMercs[cls]);
	}
	else if (type <= 85)
	{
		strcopy(model, sizeof(model), "models/props_halloween/ghost.mdl");
	}
	else if (type <= 99)
	{
		strcopy(model, sizeof(model), g_sHordeBosses[GetRandomInt(0, sizeof(g_sHordeBosses) - 1)]);
	}
	else
	{
		strcopy(model, sizeof(model), g_sHordeRobots[GetRandomInt(0, sizeof(g_sHordeRobots) - 1)]);
	}
	int body, flesh;
	if (type <= 60)
	{
		// Spy models (index 7) use skins 22/23, the others 4/5 (zombie skins, red/blue).
		int colour = team >= 2 ? team - 2 : GetRandomInt(0, 1);
		body = Horde_Dress(skeleton, model, (cls == 7 ? 22 : 4) + colour, pos);
		flesh = Horde_Dress(skeleton, g_sHordeMercParts[cls], colour, pos);
	}
	else
	{
		body = Horde_Dress(skeleton, model, team == 3 ? 1 : 0, pos);
	}
	ZombieDeath_Track(skeleton, model, body, flesh);
	SetEntProp(skeleton, Prop_Send, "m_fEffects", EF_NODRAW);
	Titan_KillEntityIn(skeleton, life);
	if (team >= 2 && body <= MaxClients)
	{
		RemoveEntity(skeleton); // undressed it would be invisible
		return 0;
	}
	return skeleton;
}

/** Native TitanSeasonal_CanSpawnZombies(). */
public any Native_CanSpawnZombies(Handle plugin, int numParams)
{
	return !Seasonal_NoSpawnMode();
}

/** Native TitanSeasonal_SpawnZombie(look, pos, team, health, life). */
public any Native_SpawnZombie(Handle plugin, int numParams)
{
	char look[16];
	GetNativeString(1, look, sizeof(look));
	float pos[3];
	GetNativeArray(2, pos, sizeof(pos));
	int team = GetNativeCell(3);
	int health = GetNativeCell(4);
	float life = GetNativeCell(5);
	if (Seasonal_NoSpawnMode() || (team != 2 && team != 3) || health <= 0 || life <= 0.0)
	{
		return 0;
	}
	// one number of each look in Horde_SpawnZombie's range of 1 to 100
	int type = StrEqual(look, "ghost") ? 61 : (StrEqual(look, "robot") ? 100 : 1);
	return Horde_SpawnZombie(type, pos, team, health, life);
}

/** Bonemerges `model` onto the (hidden) skeleton; the worn prop, or 0. */
int Horde_Dress(int skeleton, const char[] model, int skin, const float pos[3])
{
	if (!Titan_CanSpawnEntity())
	{
		return 0;
	}
	PrecacheModel(model, true);
	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop <= MaxClients)
	{
		return 0;
	}
	DispatchKeyValue(prop, "model", model);
	DispatchKeyValue(prop, "solid", "0");
	SetEntPropEnt(prop, Prop_Send, "m_hOwnerEntity", skeleton);
	SetEntProp(prop, Prop_Send, "m_fEffects", EF_BONEMERGE | EF_NOSHADOW | EF_PARENT_ANIMATES);
	TeleportEntity(prop, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(prop);
	SetVariantString("!activator");
	AcceptEntityInput(prop, "SetParent", skeleton, prop, 0);
	SetVariantString("head");
	AcceptEntityInput(prop, "SetParentAttachment", skeleton, prop, 0);
	SetEntProp(prop, Prop_Send, "m_nSkin", skin);
	return prop;
}

void Horde_OnEntityCreated(int entity, const char[] classname)
{
	if (entity > MaxClients && StrContains(classname, "tf_zombie") != -1)
	{
		SDKHook(entity, SDKHook_OnTakeDamage, Hook_SkeletonDamage);
	}
}

/** Legacy Hook_Skeleton_OnTakeDamage: npc_hurt feedback and law `kill_skeleton`. A dressed zombie bleeds (zombieblood.sp) and its killing hit goes to zombiedeath.sp. */
public Action Hook_SkeletonDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype,
	int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	int health = GetEntProp(victim, Prop_Data, "m_iHealth");
	bool kills = health > 0 && health - RoundFloat(damage) <= 0;
	bool dressed = ZombieDeath_IsTracked(victim);
	ZombieBlood_OnHit(dressed);
	if (attacker <= 0 || attacker > MaxClients || !IsClientInGame(attacker))
	{
		if (kills && dressed)
		{
			ZombieDeath_Kill(victim, 0, damage, damagetype, damagecustom, damageForce);
			return Plugin_Handled;
		}
		return Plugin_Continue;
	}
	if (HasEntProp(victim, Prop_Send, "m_iTeamNum") && GetEntProp(victim, Prop_Send, "m_iTeamNum") == GetClientTeam(attacker))
	{
		return ZombieDeath_IsTracked(victim) ? Plugin_Handled : Plugin_Continue; // a zombie item's own team cannot hurt it
	}
	if (dressed)
	{
		ZombieBlood_Show(victim, attacker, damage, damagetype, damageForce, damagePosition);
	}
	if (kills)
	{
		Seasonal_Law(attacker, LAW_KILL_SKELETON);
		if (dressed)
		{
			ZombieDeath_Kill(victim, attacker, damage, damagetype, damagecustom, damageForce);
			return Plugin_Handled;
		}
		return Plugin_Continue;
	}
	Event event = CreateEvent("npc_hurt");
	if (event != null)
	{
		event.SetInt("entindex", victim);
		event.SetInt("health", health);
		event.SetInt("attacker_player", GetClientUserId(attacker));
		event.SetInt("damageamount", RoundFloat(damage));
		event.Fire();
	}
	return Plugin_Continue;
}
