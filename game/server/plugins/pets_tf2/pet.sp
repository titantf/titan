// pets_tf2: the pet entity, its moves, sounds and mood particle. Every entity is kept as a reference
// (EntIndexToEntRef) and checked before use, so an index that now belongs to another entity is never touched (#123).
// A ground pet may be a walking NextBot instead of the flying prop (walk.sp, #1378); PetThink hands it over.
// While the owner is hidden (titan/hidden.inc: cloak, Dead Ringer, invisible, disguised) the pet waits unseen and
// silent where it was, and shows again after (#1446).

#include <titan/hidden>

#define PET_EF_NODRAW 0x20 // the engine's EF_NODRAW

static bool g_PetHidden[MAXPLAYERS + 1];

void SpawnPet(int client)
{
	int type = PetType(client);
	if (type == 0 || g_Pet[type].model[0] == '\0' || !PetRoom())
		return;

	if (g_Happiness[client] == 0)
	{
		g_Happiness[client] = GetRandomInt(5, 20);
		SaveInt(g_cHappiness, client, g_Happiness[client]);
	}
	float pos[3], ground[3];
	GetClientAbsOrigin(client, pos);
	OffsetLocation(pos);

	// A ground pet walks on the nav mesh when CBaseNPC is there (walk.sp, #1378), else it flies as before.
	int pet = Npc_SpawnNear(client, type, ground);
	g_Walk[client] = pet != -1;
	if (g_Walk[client])
		pos = ground;
	else
		pet = NewPet(type, "prop_dynamic_override", pos);
	if (pet == -1)
		return;
	g_PetRef[client] = EntIndexToEntRef(pet);
	g_State[client] = STATE_NONE;
	PetLook(client, type, pet);

	bool hidden = Titan_IsHidden(client);
	if (!hidden)
	{
		ParticleAt("ExplosionCore_sapperdestroyed", pos);
		IdleSound(client, pet, pos);
		EmitAmbientSound(SOUND_SPAWN, pos);
	}

	if (strlen(g_Name[client]) < 2)
		strcopy(g_Name[client], sizeof g_Name[], UNNAMED);

	int mood = g_Happiness[client];
	if (!g_cvMood.BoolValue || mood >= 17)
	{
		if (g_cvMood.BoolValue)
			SetPetParticle(client, pet, "superrare_beams1_newstyle");
		PrintToChat(client, "\x01" ... COLOR_NPC ... "%s" ... COLOR_WHITE ... ": Hi, %N!", g_Name[client], client);
	}
	else if (mood >= 9)
		PrintToChat(client, "\x01" ... COLOR_NPC ... "%s" ... COLOR_WHITE ... ": Hi, %N.", g_Name[client], client);
	else if (mood >= 5)
	{
		SetPetParticle(client, pet, "superrare_flies");
		PrintToChat(client, "\x01" ... COLOR_NPC ... "%s" ... COLOR_WHITE ... ": Hey %N, I'm kind of angry...", g_Name[client], client);
	}
	else if (mood >= 1)
	{
		SetPetParticle(client, pet, "superrare_stormcloud");
		PrintToChat(client, "\x01" ... COLOR_NPC ... "%s" ... COLOR_WHITE ... ": Arghhh...", g_Name[client]);
	}

	g_PetHidden[client] = false; // the new entities are drawn
	PetHide(client, pet, hidden);
	if (!g_Thinking[client])
		g_Thinking[client] = SDKHookEx(client, SDKHook_PreThink, PetThink);
	delete g_SoundTimer[client];
	g_SoundTimer[client] = CreateTimer(10.0, Timer_Sound, GetClientUserId(client));
}

/** Stops or starts drawing the pet and its mood particle, only when that changes. */
static void PetHide(int client, int pet, bool hide)
{
	if (g_PetHidden[client] == hide)
		return;
	g_PetHidden[client] = hide;
	int effects = GetEntProp(pet, Prop_Send, "m_fEffects");
	SetEntProp(pet, Prop_Send, "m_fEffects", hide ? effects | PET_EF_NODRAW : effects & ~PET_EF_NODRAW);
	int particle = g_ParticleRef[client] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(g_ParticleRef[client]);
	if (particle > MaxClients)
		AcceptEntityInput(particle, hide ? "Stop" : "Start");
}

/**
 * A new pet entity (`classname` with the pet's model) at `pos`, or -1 while the server is short of edicts
 * (#909). The caller keeps its reference.
 */
int NewPet(int type, const char[] classname, const float pos[3])
{
	if (!PetRoom())
		return -1;
	int pet = CreateEntityByName(classname);
	if (pet <= MaxClients) // -1 when no edict is free (#909)
	{
		NoRoom(FreeEdicts());
		return -1;
	}
	UsedEdict();
	PrecacheModel(g_Pet[type].model);
	SetEntityModel(pet, g_Pet[type].model);
	DispatchKeyValue(pet, "targetname", "tf2_pet");
	DispatchSpawn(pet);
	TeleportEntity(pet, pos, NULL_VECTOR, NULL_VECTOR);
	return pet;
}

/** The player's skin, size and dye on a new pet entity. */
void PetLook(int client, int type, int pet)
{
	SetEntProp(pet, Prop_Send, "m_nSkin", g_Skin[client] > 0 ? g_Skin[client] : g_Pet[type].skin);
	if (g_Pet[type].modelScale > 0.0)
		SetEntPropFloat(pet, Prop_Send, "m_flModelScale", g_Pet[type].modelScale);
	SetEntityRenderMode(pet, RENDER_TRANSADD);
	ApplyDye(client, pet);
}

void ApplyDye(int client, int pet)
{
	int type = PetType(client);
	if (type == 0 || !g_Pet[type].canBeColored)
		return;
	bool red = GetClientTeam(client) == view_as<int>(TFTeam_Red);
	switch (g_Dye[client])
	{
		case DYE_NONE: SetEntityRenderColor(pet, 255, 255, 255, 255);
		case DYE_RED: SetEntityRenderColor(pet, 255, 0, 0, 255);
		case DYE_GREEN: SetEntityRenderColor(pet, 0, 255, 0, 255);
		case DYE_BLUE: SetEntityRenderColor(pet, 0, 0, 255, 255);
		case DYE_PINK: SetEntityRenderColor(pet, 255, 0, 255, 255);
		case DYE_ORANGE: SetEntityRenderColor(pet, 255, 128, 0, 255);
		case DYE_CYAN: SetEntityRenderColor(pet, 128, 255, 255, 255);
		case DYE_LIME: SetEntityRenderColor(pet, 128, 255, 0, 255);
		case DYE_BLACK: SetEntityRenderColor(pet, 0, 0, 0, 255);
		case DYE_TEAM: SetEntityRenderColor(pet, red ? 255 : 0, 0, red ? 0 : 255, 255);
		case DYE_LTEAM: SetEntityRenderColor(pet, red ? 255 : 128, 128, red ? 128 : 255, 255);
		case DYE_DTEAM: SetEntityRenderColor(pet, red ? 128 : 0, 0, red ? 0 : 128, 255);
		case DYE_MAGIC: SetEntityRenderColor(pet, GetRandomInt(0, 2) * 127 + 1, GetRandomInt(0, 2) * 127 + 1, GetRandomInt(0, 2) * 127 + 1, 255);
	}
}

public void PetThink(int client)
{
	int pet = PetEntity(client);
	int type = PetType(client);
	if (pet == -1 || type == 0)
	{
		SDKUnhook(client, SDKHook_PreThink, PetThink);
		g_Thinking[client] = false;
		return;
	}
	bool hidden = Titan_IsHidden(client);
	PetHide(client, pet, hidden);
	if (hidden)
		return;
	if (g_Walk[client])
	{
		Npc_Think(client, pet, type);
		return;
	}
	if (Npc_TryWalk(client, pet, type))
		return;

	float pos[3], ang[3], clientPos[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	GetEntPropVector(pet, Prop_Data, "m_angRotation", ang);
	GetClientAbsOrigin(client, clientPos);

	float dist = GetVectorDistance(clientPos, pos);
	float distX = clientPos[0] - pos[0];
	float distY = clientPos[1] - pos[1];
	float speed = (dist - 64.0) / 54.0;
	if (FloatAbs(speed) < 0.3)
		speed *= 0.1;

	if (dist > 1024.0) // too far: next to the owner again
	{
		float near[3];
		GetClientAbsOrigin(client, near);
		OffsetLocation(near);
		TeleportEntity(pet, near, NULL_VECTOR, NULL_VECTOR);
		GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	}
	if (pos[0] < clientPos[0]) pos[0] += speed;
	if (pos[0] > clientPos[0]) pos[0] -= speed;
	if (pos[1] < clientPos[1]) pos[1] += speed;
	if (pos[1] > clientPos[1]) pos[1] -= speed;

	switch (g_Pet[type].height)
	{
		case HEIGHT_GROUND: pos[2] = clientPos[2];
		case HEIGHT_CUSTOM: pos[2] = clientPos[2] + float(g_Pet[type].heightCustom);
	}

	if (!(GetEntityFlags(client) & FL_ONGROUND))
		SetPetState(client, pet, type, STATE_JUMPING);
	else if (FloatAbs(speed) > 0.2)
		SetPetState(client, pet, type, STATE_WALKING);
	else
		SetPetState(client, pet, type, STATE_IDLE);

	ang[1] = (ArcTangent2(distY, distX) * 180.0) / 3.14;
	TeleportEntity(pet, pos, ang, NULL_VECTOR);
	MoveParticle(client, pos, ang);
}

/** The mood particle follows the pet. */
void MoveParticle(int client, const float pos[3], const float ang[3])
{
	int particle = g_ParticleRef[client] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(g_ParticleRef[client]);
	if (particle > MaxClients)
	{
		float above[3];
		above = pos;
		above[2] += 4.0;
		TeleportEntity(particle, above, ang, NULL_VECTOR);
	}
}

void SetPetState(int client, int pet, int type, int status)
{
	if (g_State[client] == status)
		return;
	g_State[client] = status;
	if (g_Walk[client])
		Npc_Sequence(client, pet, status);
	else
	{
		switch (status)
		{
			case STATE_IDLE: SetVariantString(g_Pet[type].animIdle);
			case STATE_WALKING: SetVariantString(g_Pet[type].animWalk);
			case STATE_JUMPING: SetVariantString(g_Pet[type].animJump);
		}
		AcceptEntityInput(pet, "SetAnimation");
	}
	if (status == STATE_JUMPING && g_Pet[type].soundJump[0] != '\0')
	{
		float pos[3];
		GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
		EmitAmbientSound(g_Pet[type].soundJump, pos, pet, _, _, 0.13, g_Pet[type].pitch);
	}
}

/** One of the pet's idle sounds at `pos`; nothing for a pet without one. */
void IdleSound(int client, int pet, const float pos[3])
{
	int type = PetType(client);
	if (type == 0 || g_Pet[type].sounds == 0)
		return;
	char key[32], sound[PLATFORM_MAX_PATH];
	FormatEx(key, sizeof key, "sound %d %d", type, GetRandomInt(1, g_Pet[type].sounds));
	if (g_Text.GetString(key, sound, sizeof sound) && sound[0] != '\0')
		EmitAmbientSound(sound, pos, pet, _, _, 0.5, g_Pet[type].pitch);
}

public Action Timer_Sound(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
		return Plugin_Stop;
	g_SoundTimer[client] = null;
	int pet = PetEntity(client);
	if (pet == -1)
		return Plugin_Stop;
	float pos[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	if (!g_PetHidden[client])
		IdleSound(client, pet, pos);
	g_SoundTimer[client] = CreateTimer(GetRandomFloat(20.0, 60.0), Timer_Sound, userid);
	return Plugin_Stop;
}

public Action Timer_Mood(Handle timer)
{
	if (!g_cvMood.BoolValue)
		return Plugin_Continue;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && g_Type[i] > 0 && AreClientCookiesCached(i))
		{
			g_Happiness[i] = GetRandomInt(1, 27);
			SaveInt(g_cHappiness, i, g_Happiness[i]);
		}
	}
	return Plugin_Continue;
}

void SetPetParticle(int client, int pet, const char[] effect)
{
	if (!g_cvMoodEffects.BoolValue || g_ParticleRef[client] != INVALID_ENT_REFERENCE || !PetRoom())
		return;
	int particle = CreateEntityByName("info_particle_system");
	if (particle <= MaxClients)
	{
		NoRoom(FreeEdicts());
		return;
	}
	UsedEdict();
	float pos[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	TeleportEntity(particle, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchKeyValue(particle, "targetname", "tf2particle");
	DispatchKeyValue(particle, "effect_name", effect);
	DispatchSpawn(particle);
	ActivateEntity(particle);
	AcceptEntityInput(particle, "start");
	g_ParticleRef[client] = EntIndexToEntRef(particle);
}

/** A one-off particle effect at `pos` for everyone. */
void ParticleAt(const char[] effect, const float pos[3])
{
	int table = FindStringTable("ParticleEffectNames");
	int index = table == INVALID_STRING_TABLE ? INVALID_STRING_INDEX : FindStringIndex(table, effect);
	if (index == INVALID_STRING_INDEX)
		return;
	TE_Start("TFParticleEffect");
	TE_WriteFloat("m_vecOrigin[0]", pos[0]);
	TE_WriteFloat("m_vecOrigin[1]", pos[1]);
	TE_WriteFloat("m_vecOrigin[2]", pos[2]);
	TE_WriteNum("m_iParticleSystemIndex", index);
	TE_SendToAll();
}

void OffsetLocation(float pos[3])
{
	pos[0] += GetRandomFloat(-128.0, 128.0);
	pos[1] += GetRandomFloat(-128.0, 128.0);
}

/** Removes the player's pet and particle when they still exist; never touches an entity by an old index. */
void KillPet(int client, bool effect)
{
	if (g_Thinking[client])
	{
		SDKUnhook(client, SDKHook_PreThink, PetThink);
		g_Thinking[client] = false;
	}
	int pet = PetEntity(client);
	if (pet > MaxClients)
	{
		if (effect && !g_PetHidden[client])
		{
			float pos[3];
			GetEntPropVector(pet, Prop_Send, "m_vecOrigin", pos);
			ParticleAt("ExplosionCore_MidAir", pos);
		}
		AcceptEntityInput(pet, "Kill");
	}
	int particle = g_ParticleRef[client] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(g_ParticleRef[client]);
	if (particle > MaxClients)
		AcceptEntityInput(particle, "Kill");
	ForgetPet(client);
}

void ForgetPet(int client)
{
	g_PetRef[client] = INVALID_ENT_REFERENCE;
	g_ParticleRef[client] = INVALID_ENT_REFERENCE;
	g_State[client] = STATE_NONE;
	g_PetHidden[client] = false;
	Npc_Forget(client);
}

void SaveInt(Cookie cookie, int client, int value)
{
	char text[16];
	IntToString(value, text, sizeof text);
	cookie.Set(client, text);
}
