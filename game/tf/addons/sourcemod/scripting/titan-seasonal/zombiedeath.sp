// titan-seasonal: how a dressed horde zombie dies (#1512).
// A horde zombie is a hidden tf_zombie skeleton wearing another model
// (horde.sp). The stock death shows the skeleton's bones and splits into three
// small skeletons, so the killing hit is taken over here:
//  - the worn model becomes a ragdoll on the players' own PCs (render effect
//    "ragdoll"), pushed by the hit; the server drops its entities at once;
//  - an explosion breaks it into the model's own gibs (client side, 10 s);
//  - a headshot takes the head: a body group on the Pyro and most robots; the
//    other mercs get their head bone shrunk and play the game's headshot death,
//    because a ragdoll would grow the head back;
//  - melee and heavy hits take the right arm of the Engineer and the Pyro, the
//    only models whose arm can be hidden;
//  - ghosts and Merasmus have no physics: they vanish in a puff.
// Everything is capped. Only a flying head or arm is a new entity, behind
// Titan_CanSpawnEntity(). Plain skeletons (halloween, zombiemob, the egg) keep
// their stock bones. What lies around afterwards, and its caps and fades, is in
// zombieremains.sp.

#define ZDEATH_SKIN 500              // marks a dressed skeleton (it is never drawn); its bones message is dropped
#define ZDEATH_MAX_HEADLESS 6        // of those, headless bodies
#define ZDEATH_MAX_PARTS 6           // of those, flying heads and arms
#define ZDEATH_MAX_GIBBED 4          // zombies broken into gibs per ZDEATH_GIB_LIFE
#define ZDEATH_GIB_LIFE 10.0         // fade time in the models' own break lists
#define ZDEATH_HEAVY_HIT 100.0
#define ZDEATH_GIB_RANGE 3000.0
#define ZDEATH_HITGROUP_HEAD 1
#define ZDEATH_PYRO 6                // index in g_sHordeMercs
#define ZDEATH_FSOLID_NOT_SOLID 4
#define ZDEATH_ROBOT_GIBS 10         // the robots with a head body group and gibs, first in the lists below

enum
{
	ZKind_None,   // not dressed by the horde
	ZKind_Merc,
	ZKind_Robot,
	ZKind_Bones,  // a ragdoll and nothing else (Sentry Buster, four robots)
	ZKind_Gibs,   // a ragdoll or gibs, no loose head (Horseless Headless Horsemann)
	ZKind_Smoke   // no physics (ghost, Merasmus)
};

// Same order as g_sHordeMercs.
static const char g_sZHeads[][] =
{
	"models/player/gibs/scoutgib007.mdl", "models/player/gibs/snipergib005.mdl", "models/player/gibs/soldiergib007.mdl",
	"models/player/gibs/demogib006.mdl", "models/player/gibs/medicgib007.mdl", "models/player/gibs/heavygib007.mdl",
	"models/player/gibs/pyrogib008.mdl", "models/player/gibs/spygib007.mdl", "models/player/gibs/engineergib006.mdl"
};

static const char g_sZRobots[ZDEATH_ROBOT_GIBS][] =
{
	"models/bots/scout/bot_scout.mdl", "models/bots/soldier/bot_soldier.mdl", "models/bots/pyro/bot_pyro.mdl",
	"models/bots/demo/bot_demo.mdl", "models/bots/heavy/bot_heavy.mdl", "models/bots/scout_boss/bot_scout_boss.mdl",
	"models/bots/soldier_boss/bot_soldier_boss.mdl", "models/bots/pyro_boss/bot_pyro_boss.mdl",
	"models/bots/demo_boss/bot_demo_boss.mdl", "models/bots/heavy_boss/bot_heavy_boss.mdl"
};

static const char g_sZRobotHeads[ZDEATH_ROBOT_GIBS][] =
{
	"models/bots/gibs/scoutbot_gib_head.mdl", "models/bots/gibs/soldierbot_gib_head.mdl", "models/bots/gibs/pyrobot_gib_head.mdl",
	"models/bots/gibs/demobot_gib_head.mdl", "models/bots/gibs/heavybot_gib_head.mdl", "models/bots/gibs/scoutbot_gib_boss_head.mdl",
	"models/bots/gibs/soldierbot_gib_boss_head.mdl", "models/bots/gibs/pyrobot_gib_boss_head.mdl",
	"models/bots/gibs/demobot_gib_boss_head.mdl", "models/bots/gibs/heavybot_gib_boss_head.mdl"
};

/** m_nBody that hides the head, same order (the Demoman bots have a smile group before it). */
static const int g_iZRobotHeadless[ZDEATH_ROBOT_GIBS] = { 1, 1, 1, 2, 1, 1, 1, 1, 2, 1 };

static int g_iZRef[TITAN_ENTITY_SLOTS];
static int g_iZKind[TITAN_ENTITY_SLOTS];
static int g_iZIndex[TITAN_ENTITY_SLOTS];
static int g_iZBody[TITAN_ENTITY_SLOTS];
static int g_iZFlesh[TITAN_ENTITY_SLOTS];
static int g_iZHitGroup[TITAN_ENTITY_SLOTS];
static int g_iZHitTick[TITAN_ENTITY_SLOTS];

static float g_flZGibbed[ZDEATH_MAX_GIBBED];
static int g_iZGibbedNext;

void ZombieDeath_Init()
{
	UserMsg id = GetUserMessageId("BreakModel");
	if (id == INVALID_MESSAGE_ID)
	{
		LogError("Horde: no BreakModel message, dying zombies still show skeleton bones");
		return;
	}
	HookUserMessage(id, Hook_ZombieBreakModel, true);
}

void ZombieDeath_OnMapStart()
{
	for (int i = 0; i < ZDEATH_MAX_GIBBED; i++)
	{
		g_flZGibbed[i] = -100.0;
	}
}

/** The bones of a dressed skeleton, however it goes (killed, timed out, round restart). */
public Action Hook_ZombieBreakModel(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	float skip[3];
	msg.ReadShort(); // the model
	msg.ReadVecCoord(skip);
	msg.ReadAngles(skip);
	return msg.ReadShort() == ZDEATH_SKIN ? Plugin_Handled : Plugin_Continue;
}

/** `skeleton` wears `body` (`model`) and, for a merc, `flesh`: its death is ours. */
void ZombieDeath_Track(int skeleton, const char[] model, int body, int flesh)
{
	if (!Titan_EntSlot(skeleton) || body <= MaxClients)
	{
		return;
	}
	int kind = ZKind_Bones;
	int index = 0;
	for (int i = 0; i < sizeof(g_sHordeMercs); i++)
	{
		if (StrEqual(model, g_sHordeMercs[i]))
		{
			kind = ZKind_Merc;
			index = i;
			PrecacheModel(g_sZHeads[i]);
		}
	}
	for (int i = 0; i < ZDEATH_ROBOT_GIBS; i++)
	{
		if (StrEqual(model, g_sZRobots[i]))
		{
			kind = ZKind_Robot;
			index = i;
			PrecacheModel(g_sZRobotHeads[i]);
		}
	}
	if (StrContains(model, "ghost") != -1 || StrContains(model, "merasmus") != -1)
	{
		kind = ZKind_Smoke;
	}
	else if (StrContains(model, "headless_hatman") != -1)
	{
		kind = ZKind_Gibs;
	}
	g_iZRef[skeleton] = EntIndexToEntRef(skeleton);
	g_iZKind[skeleton] = kind;
	g_iZIndex[skeleton] = index;
	g_iZBody[skeleton] = EntIndexToEntRef(body);
	g_iZFlesh[skeleton] = flesh > MaxClients ? EntIndexToEntRef(flesh) : INVALID_ENT_REFERENCE;
	g_iZHitTick[skeleton] = 0;
	SetEntProp(skeleton, Prop_Send, "m_nSkin", ZDEATH_SKIN);
	SDKHook(skeleton, SDKHook_TraceAttack, Hook_ZombieTrace);
}

bool ZombieDeath_IsTracked(int skeleton)
{
	return Titan_EntSlot(skeleton) && g_iZKind[skeleton] != ZKind_None && g_iZRef[skeleton] == EntIndexToEntRef(skeleton);
}

/** ZKind_* of a tracked zombie. */
int ZombieDeath_Kind(int skeleton)
{
	return ZombieDeath_IsTracked(skeleton) ? g_iZKind[skeleton] : ZKind_None;
}

/** Where the hit landed: the damage itself does not say it for a non-player. */
public Action Hook_ZombieTrace(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &ammotype, int hitbox, int hitgroup)
{
	if (Titan_EntSlot(victim))
	{
		g_iZHitGroup[victim] = hitgroup;
		g_iZHitTick[victim] = GetGameTickCount();
	}
	return Plugin_Continue;
}

/** The killing hit of a tracked zombie; the caller blocks the damage itself. */
void ZombieDeath_Kill(int skeleton, int attacker, float damage, int damagetype, int custom, const float force[3])
{
	int kind = g_iZKind[skeleton];
	int index = g_iZIndex[skeleton];
	int body = EntRefToEntIndex(g_iZBody[skeleton]);
	g_iZKind[skeleton] = ZKind_None;

	// Dead for the game: takes no hits, blocks nobody, stops walking.
	SetEntProp(skeleton, Prop_Data, "m_takedamage", 0);
	SetEntProp(skeleton, Prop_Send, "m_usSolidFlags", GetEntProp(skeleton, Prop_Send, "m_usSolidFlags") | ZDEATH_FSOLID_NOT_SOLID);
	SetEntProp(skeleton, Prop_Data, "m_nNextThinkTick", -1);
	EmitGameSoundToAll("Halloween.skeleton_break", skeleton);
	if (attacker > 0 && attacker <= MaxClients && IsClientInGame(attacker))
	{
		Event event = CreateEvent("skeleton_killed_quest"); // the stock death fires it
		if (event != null)
		{
			event.SetInt("player", GetClientUserId(attacker));
			event.Fire();
		}
	}

	float pos[3], ang[3], dir[3];
	GetEntPropVector(skeleton, Prop_Data, "m_vecAbsOrigin", pos);
	GetEntPropVector(skeleton, Prop_Data, "m_angAbsRotation", ang);
	ZombieDeath_Direction(attacker, pos, force, dir);

	if (body <= MaxClients || ZombieRemains_Room() < 1)
	{
		ZombieDeath_Hide(skeleton, body);
		RequestFrame(Frame_ZombieRemove, g_iZRef[skeleton]);
		return;
	}
	if (kind == ZKind_Smoke)
	{
		pos[2] += 40.0;
		Titan_CreateParticleAt(HORDE_PORTAL_OPEN, pos, 1.5);
		ZombieDeath_Hide(skeleton, body);
		ZombieRemains_Add(ZRemains_Source, skeleton, g_iZBody[skeleton], g_iZFlesh[skeleton]);
		return;
	}

	bool canBreak = kind == ZKind_Merc || kind == ZKind_Robot || kind == ZKind_Gibs;
	if (canBreak && (damagetype & DMG_BLAST) && ZombieDeath_Break(body, pos, ang))
	{
		ZombieDeath_Hide(skeleton, body);
		ZombieRemains_Add(ZRemains_Source, skeleton, g_iZBody[skeleton], g_iZFlesh[skeleton]);
		return;
	}

	int team = GetEntProp(body, Prop_Send, "m_nSkin") & 1; // the zombie skins are red/blue pairs (4/5, 22/23)
	int hidden = 0;
	bool head = custom == TF_CUSTOM_HEADSHOT || custom == TF_CUSTOM_DECAPITATION
		|| ((damagetype & DMG_BULLET) && g_iZHitTick[skeleton] == GetGameTickCount() && g_iZHitGroup[skeleton] == ZDEATH_HITGROUP_HEAD);
	if (head && kind == ZKind_Robot)
	{
		hidden = g_iZRobotHeadless[index];
		ZombieDeath_Part(g_sZRobotHeads[index], 0, pos, ang, dir);
	}
	else if (head && kind == ZKind_Merc && index == ZDEATH_PYRO)
	{
		hidden = 1;
		ZombieDeath_Part(g_sZHeads[index], team, pos, ang, dir);
	}
	else if (head && kind == ZKind_Merc && ZombieRemains_Count(ZRemains_Headless) < ZDEATH_MAX_HEADLESS)
	{
		ZombieDeath_Part(g_sZHeads[index], team, pos, ang, dir);
		ZombieDeath_Headless(skeleton);
		return;
	}
	else if (!head && kind == ZKind_Merc && ((damagetype & DMG_CLUB) || damage >= ZDEATH_HEAVY_HIT))
	{
		if (index == ZDEATH_PYRO)
		{
			hidden = 8; // body group "righthand"
			ZombieDeath_Part("models/player/gibs/pyrogib004.mdl", team, pos, ang, dir);
		}
		else if (index == sizeof(g_sHordeMercs) - 1) // Engineer
		{
			hidden = 4; // body group "rightarm"
			ZombieDeath_Part("models/player/gibs/engineergib003.mdl", team, pos, ang, dir);
		}
	}
	ZombieDeath_Ragdoll(skeleton, body, hidden, dir, damage);
}

/** Way the hit pushes: its own force, else away from the attacker, else up. */
void ZombieDeath_Direction(int attacker, const float pos[3], const float force[3], float dir[3])
{
	dir = force;
	if (NormalizeVector(dir, dir) > 1.0)
	{
		return;
	}
	dir = view_as<float>({ 0.0, 0.0, 1.0 });
	if (attacker > 0 && attacker <= MaxClients && IsClientInGame(attacker))
	{
		float from[3], away[3];
		GetClientAbsOrigin(attacker, from);
		SubtractVectors(pos, from, away);
		if (NormalizeVector(away, away) > 1.0)
		{
			dir = away;
		}
	}
}

/** The worn model becomes a ragdoll on every client, in the pose it had. */
static void ZombieDeath_Ragdoll(int skeleton, int body, int hidden, const float dir[3], float damage)
{
	float push = damage * 200.0;
	push = push < 10000.0 ? 10000.0 : (push > 45000.0 ? 45000.0 : push);
	float force[3];
	force = dir;
	ScaleVector(force, push);
	force[2] += push * 0.3;
	SetEntPropVector(body, Prop_Send, "m_vecForce", force);
	SetEntProp(body, Prop_Send, "m_nForceBone", 1);
	SetEntProp(body, Prop_Send, "m_nBody", hidden);
	SetEntityRenderFx(body, RENDERFX_RAGDOLL);
	int flesh = EntRefToEntIndex(g_iZFlesh[skeleton]);
	if (flesh > MaxClients)
	{
		RemoveEntity(flesh); // no physics: it cannot follow the ragdoll
	}
	ZombieRemains_Add(ZRemains_Source, skeleton, g_iZBody[skeleton], g_iZFlesh[skeleton]);
	ZombieRemains_RagdollBorn();
}

/** The model's own gibs, made by the clients near it; false when enough zombies are in pieces. */
static bool ZombieDeath_Break(int body, float pos[3], float ang[3])
{
	float now = GetGameTime();
	if (now - g_flZGibbed[g_iZGibbedNext] < ZDEATH_GIB_LIFE)
	{
		return false;
	}
	int clients[MAXPLAYERS + 1];
	int count = 0;
	float at[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			GetClientEyePosition(client, at);
			if (GetVectorDistance(at, pos) < ZDEATH_GIB_RANGE)
			{
				clients[count++] = client;
			}
		}
	}
	if (count > 0)
	{
		BfWrite msg = UserMessageToBfWrite(StartMessage("BreakModel", clients, count));
		msg.WriteShort(GetEntProp(body, Prop_Send, "m_nModelIndex"));
		msg.WriteVecCoord(pos);
		msg.WriteAngles(ang);
		msg.WriteShort(GetEntProp(body, Prop_Send, "m_nSkin") & 1);
		EndMessage();
	}
	g_flZGibbed[g_iZGibbedNext] = now;
	g_iZGibbedNext = (g_iZGibbedNext + 1) % ZDEATH_MAX_GIBBED;
	return true;
}

/** No head bone and the game's headshot death; zombieremains.sp plays and fades it. */
static void ZombieDeath_Headless(int skeleton)
{
	SetEntPropFloat(skeleton, Prop_Send, "m_flHeadScale", 0.01);
	SetVariantString("self.ResetSequence(self.LookupSequence(\"primary_death_headshot\"))");
	AcceptEntityInput(skeleton, "RunScriptCode");
	ZombieRemains_Add(ZRemains_Headless, skeleton, g_iZBody[skeleton], g_iZFlesh[skeleton]);
}

/** A head or arm that flies off. The gib models are cut in body space, so they start at the zombie's feet. */
static void ZombieDeath_Part(const char[] model, int skin, const float pos[3], const float ang[3], const float dir[3])
{
	// One slot stays free for the body itself.
	if (ZombieRemains_Count(ZRemains_Part) >= ZDEATH_MAX_PARTS || ZombieRemains_Room() < 2 || !Titan_CanSpawnEntity())
	{
		return;
	}
	PrecacheModel(model);
	int part = CreateEntityByName("prop_physics_override");
	if (part <= MaxClients)
	{
		return;
	}
	DispatchKeyValue(part, "model", model);
	DispatchKeyValue(part, "spawnflags", "4"); // debris: players walk through it
	DispatchKeyValueVector(part, "origin", pos);
	DispatchKeyValueVector(part, "angles", ang);
	if (!DispatchSpawn(part) || !IsValidEntity(part))
	{
		return;
	}
	SetEntProp(part, Prop_Send, "m_nSkin", skin);
	float vel[3];
	vel = dir;
	ScaleVector(vel, 220.0);
	vel[2] += 260.0;
	TeleportEntity(part, NULL_VECTOR, NULL_VECTOR, vel);
	Titan_KillEntityIn(part, ZDEATH_PART_LIFE + 1.0); // also when this plugin goes away
	ZombieRemains_Add(ZRemains_Part, part);
}

/** Gone from sight now, removed a moment later: not inside its own damage call. */
static void ZombieDeath_Hide(int skeleton, int body)
{
	int flesh = EntRefToEntIndex(g_iZFlesh[skeleton]);
	if (body > MaxClients)
	{
		SetEntProp(body, Prop_Send, "m_fEffects", GetEntProp(body, Prop_Send, "m_fEffects") | EF_NODRAW);
	}
	if (flesh > MaxClients)
	{
		SetEntProp(flesh, Prop_Send, "m_fEffects", GetEntProp(flesh, Prop_Send, "m_fEffects") | EF_NODRAW);
	}
}
