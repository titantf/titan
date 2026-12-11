// titan-seasonal: zombie hordes (legacy titan/event/halloween/zombie/function.sp).
// `sm_spawnhorde` (root) raises 5–12 skeletons dressed as mercenaries (60 %),
// ghosts (25 %), bosses (14 %) or robots (1 %) at a remembered player
// position after a short show; they die after 60 s. (The automatic horde
// timer was disabled in the legacy core.) Skeleton damage feeds the
// `npc_hurt` event and a kill progresses law `kill_skeleton`.

#define MINPLAYERS_HORDE 6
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

static const char g_sHordeMercs[][] =
{
	"models/player/scout.mdl", "models/player/sniper.mdl", "models/player/soldier.mdl", "models/player/demo.mdl",
	"models/player/medic.mdl", "models/player/heavy.mdl", "models/player/pyro.mdl", "models/player/spy.mdl",
	"models/player/engineer.mdl"
};

static const char g_sHordeBosses[][] =
{
	"models/bots/merasmus/merasmus.mdl", "models/bots/headless_hatman.mdl", "models/bots/demo/bot_sentry_buster.mdl",
	"models/props_halloween/ghost.mdl"
};

static const char g_sHordeRobots[][] =
{
	"models/bots/scout/bot_scout.mdl", "models/bots/soldier/bot_soldier.mdl", "models/bots/pyro/bot_pyro.mdl",
	"models/bots/demoman/bot_demo.mdl", "models/bots/heavy/bot_heavy.mdl", "models/bots/engineer/bot_engineer.mdl",
	"models/bots/medic/bot_medic.mdl", "models/bots/sniper/bot_sniper.mdl", "models/bots/spy/bot_spy.mdl",
	"models/bots/scout_boss/bot_scout_boss.mdl", "models/bots/soldier_boss/bot_soldier_boss.mdl",
	"models/bots/pyro_boss/bot_pyro_boss.mdl", "models/bots/demo_boss/bot_demo_boss.mdl",
	"models/bots/heavy_boss/bot_heavy_boss.mdl"
};

float g_flHordePos[3];

void Horde_Init()
{
	RegAdminCmd("sm_spawnhorde", Command_SpawnHorde, ADMFLAG_ROOT, "Raise a zombie horde where you stand");
}

void Horde_OnMapStart()
{
	PrecacheSound("misc/halloween/spell_skeleton_horde_rise.wav", true);
	if (Seasonal_IsNormalMode() || Seasonal_IsMvM())
	{
		CreateTimer(GetRandomFloat(30.0, 40.0), Timer_SaveHordePosition, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_SaveHordePosition(Handle timer)
{
	Seasonal_SavePosition(g_flHordePos, true);
	return Plugin_Continue;
}

public Action Command_SpawnHorde(int client, int args)
{
	if (client > 0)
	{
		GetClientAbsOrigin(client, g_flHordePos);
		Horde_Start(true);
	}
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
	g_flHordePos[2] += 75.0;
	Titan_CreateParticleAt("eyeboss_death_vortex", g_flHordePos, 10.0);
	char sound[PLATFORM_MAX_PATH];
	strcopy(sound, sizeof(sound), g_sHordeSounds[GetRandomInt(0, sizeof(g_sHordeSounds) - 1)]);
	PrecacheSound(sound);
	EmitSoundToAll(sound);
	CreateTimer(2.5, Timer_HordeTeleport, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_HordeTeleport(Handle timer)
{
	EmitSoundToAll("misc/halloween/gotohell.wav");
	CreateTimer(2.5, Timer_HordeSpawn, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public Action Timer_HordeSpawn(Handle timer)
{
	Titan_CreateParticleAt("eyeboss_tp_vortex", g_flHordePos, 3.0);
	EmitSoundToAll("misc/halloween/spell_skeleton_horde_rise.wav");
	int type = GetRandomInt(1, 100);
	int count = GetRandomInt(5, 12);
	for (int i = 0; i < count; i++)
	{
		Horde_SpawnZombie(type, g_flHordePos);
	}
	return Plugin_Stop;
}

void Horde_SpawnZombie(int type, float pos[3])
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	pos[0] += GetRandomFloat(-100.0, 100.0);
	pos[1] += GetRandomFloat(-100.0, 100.0);
	pos[2] += GetRandomFloat(10.0, 50.0);
	int skeleton = CreateEntityByName("tf_zombie");
	if (skeleton <= MaxClients)
	{
		return;
	}
	TeleportEntity(skeleton, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(skeleton);
	SetEntProp(skeleton, Prop_Data, "m_iHealth", 300);
	SetEntProp(skeleton, Prop_Data, "m_iMaxHealth", 300);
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
	PrecacheModel(model, true);
	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop > MaxClients)
	{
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
		// Spy models (index 7) use skins 22/23, the others 4/5 (zombie skins).
		SetEntProp(prop, Prop_Send, "m_nSkin", cls == 7 ? GetRandomInt(22, 23) : GetRandomInt(4, 5));
	}
	SetEntProp(skeleton, Prop_Send, "m_fEffects", EF_NODRAW);
	Titan_KillEntityIn(skeleton, HALLOWEEN_HORDE_MAX_LIFE);
}

void Horde_OnEntityCreated(int entity, const char[] classname)
{
	if (entity > MaxClients && StrContains(classname, "tf_zombie") != -1)
	{
		SDKHook(entity, SDKHook_OnTakeDamage, Hook_SkeletonDamage);
	}
}

/** Legacy Hook_Skeleton_OnTakeDamage: npc_hurt feedback and law `kill_skeleton`. */
public Action Hook_SkeletonDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (attacker <= 0 || attacker > MaxClients || !IsClientInGame(attacker))
	{
		return Plugin_Continue;
	}
	if (HasEntProp(victim, Prop_Send, "m_iTeamNum") && GetEntProp(victim, Prop_Send, "m_iTeamNum") == GetClientTeam(attacker))
	{
		return Plugin_Continue;
	}
	int health = GetEntProp(victim, Prop_Data, "m_iHealth");
	if (health > 0 && health - RoundFloat(damage) <= 0)
	{
		Seasonal_Law(attacker, LAW_KILL_SKELETON);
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
