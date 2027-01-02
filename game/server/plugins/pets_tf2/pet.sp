// pets_tf2: the pet entity, its moves, sounds and mood particle. Every entity is kept as a reference
// (EntIndexToEntRef) and checked before use, so an index that now belongs to another entity is never touched (#123).
// A ground pet may be a walking NextBot instead of the flying prop (walk.sp, #1378); PetThink hands it over, and
// the flying one is moved by move.sp and animated by anim.sp (#1606). Both look the same as they go (motion.sp, #2011).
// While the owner is hidden (titan/hidden.inc: cloak, Dead Ringer, invisible, disguised) the pet waits unseen and
// silent where it was, and shows again after (#1446). On a disguise the pet of the copied player takes its place, for
// the enemy team only (disguise.sp, #1841).

#include <titan/hidden>

static bool g_PetHidden[MAXPLAYERS + 1];

/** A seal is out: the next maps have its files in the download table. The first owner hears it when this one has not (#1690). */
static void Seal_Used(int client, int type)
{
	if (StrContains(g_Pet[type].model, "models/props_selbyen/seal") != 0)
		return;
	UsedLately_Mark("seal");
	if (!g_SealsOffered)
	{
		g_SealsOffered = true;
		PrintToChat(client, TITAN_PLAIN ... "If you can't see your Seal, you will from the next map on: your game downloads it then.");
	}
}

/** Puts the player's pet beside them. `quiet`: it was only away for a while, so no puff, no sound and no hello. */
void SpawnPet(int client, bool quiet = false)
{
	int type = PetType(client);
	if (type == 0 || g_Pet[type].model[0] == '\0' || !PetRoom())
		return;

	quiet = quiet || Copy_Type(client) != 0;
	if (g_Happiness[client] == 0 && Copy_Type(client) == 0)
	{
		g_Happiness[client] = GetRandomInt(5, 20);
		SaveInt(g_cHappiness, client, g_Happiness[client]);
	}
	float pos[3], ground[3];
	GetClientAbsOrigin(client, pos);
	Space_Near(client, type, pos);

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
	g_PetTaken[client] = 0;
	Seal_Used(client, type);
	g_State[client] = STATE_NONE;
	PetLook(client, type, pet);
	if (!g_Walk[client])
	{
		Move_Start(client, pet);
		Acts_Start(client, pet, type);
	}

	bool hidden = PetUnseen(client);
	if (!hidden && !quiet)
	{
		ParticleAt("ExplosionCore_sapperdestroyed", pos, client);
		IdleSound(client, pet, pos);
		PetSound(client, SOUND_SPAWN, pos, SOUND_FROM_WORLD, SNDVOL_NORMAL, SNDPITCH_NORMAL);
		Age_Party(client, pos);
	}

	if (strlen(g_Name[client]) < 2)
		strcopy(g_Name[client], sizeof g_Name[], UNNAMED);

	g_PetHidden[client] = false; // the new entities are drawn
	Hats_Keep(client);
	if (Copy_Type(client) == 0)
		Mood(client, pet, quiet);

	PetHide(client, pet, hidden);
	delete g_SoundTimer[client];
	g_SoundTimer[client] = CreateTimer(10.0, Timer_Sound, GetClientUserId(client));
}

/** What a pet that is an item shows: its effect and title (title.sp), and unless `quiet` what it says to its owner. */
static void ItemMood(int client, bool quiet)
{
	Title_Keep(client);
	if (quiet)
		return;
	char name[NAME_LEN], says[96];
	Pet_Name(client, name, sizeof name);
	switch (g_Item[client].hunger)
	{
		case HUNGER_STARVING: FormatEx(says, sizeof says, "%N, I'm starving! Type !pets to feed me.", client);
		case HUNGER_HUNGRY: FormatEx(says, sizeof says, "Hi, %N. I'm hungry...", client);
		default: FormatEx(says, sizeof says, Age_Birthday(client) ? "Hi, %N! It's my birthday today!" : "Hi, %N!", client);
	}
	PrintToChat(client, "\x01" ... COLOR_NPC ... "%s" ... COLOR_WHITE ... ": %s", name, says);
}

/** What the mood of their own pet shows: its particle, and unless `quiet` what it says to them. */
static void Mood(int client, int pet, bool quiet)
{
	if (Loan_Type(client) > 0) // not their pet: it has no mood and says nothing
		return;
	if (Item_Filled(client))
	{
		ItemMood(client, quiet);
		return;
	}
	int mood = g_Happiness[client];
	char says[64];
	if (!g_cvMood.BoolValue || mood >= 17)
	{
		if (g_cvMood.BoolValue)
			SetPetParticle(client, pet, "superrare_beams1_newstyle");
		FormatEx(says, sizeof says, "Hi, %N!", client);
	}
	else if (mood >= 9)
		FormatEx(says, sizeof says, "Hi, %N.", client);
	else if (mood >= 5)
	{
		SetPetParticle(client, pet, "superrare_flies");
		FormatEx(says, sizeof says, "Hey %N, I'm kind of angry...", client);
	}
	else
	{
		SetPetParticle(client, pet, "superrare_stormcloud");
		strcopy(says, sizeof says, "Arghhh...");
	}
	if (!quiet)
		PrintToChat(client, "\x01" ... COLOR_NPC ... "%s" ... COLOR_WHITE ... ": %s", g_Name[client], says);
}

/** The player went out of sight: so does the pet, now and not at its next turn. */
void PetHideNow(int client)
{
	int pet = PetEntity(client);
	if (pet != -1)
		PetHide(client, pet, true);
}

/** The pet that is out waits unseen. */
bool PetIsHidden(int client)
{
	return g_PetHidden[client];
}

/** Stops or starts drawing the pet and its mood particle, only when that changes. */
static void PetHide(int client, int pet, bool hide)
{
	if (g_PetHidden[client] == hide)
		return;
	g_PetHidden[client] = hide;
	int effects = GetEntProp(pet, Prop_Send, "m_fEffects");
	SetEntProp(pet, Prop_Send, "m_fEffects", hide ? effects | PET_EF_NODRAW : effects & ~PET_EF_NODRAW);
	if (hide)
	{
		int particle = g_ParticleRef[client] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(g_ParticleRef[client]);
		if (particle > MaxClients)
			Titan_EndEffect(particle);
		g_ParticleRef[client] = INVALID_ENT_REFERENCE;
		Title_Unsee(client);
	}
	else if (Copy_Type(client) == 0)
		Mood(client, pet, true); // its effect, again
	Acts_Hide(client, hide);
	Hats_Hide(client, hide);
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
	DispatchKeyValue(pet, "solid", "0"); // players and shots pass through it
	DispatchSpawn(pet);
	TeleportEntity(pet, pos, NULL_VECTOR, NULL_VECTOR);
	return pet;
}

/**
 * A model whose shape is far above its origin has a negative lift, so its entity is under the floor (#1865). Only
 * TF2's own input scales the box by which the game picks who is sent the pet; without it that box is under the
 * floor too, and nobody gets it. Its light comes from where the player is, not from under the map.
 */
static void LowOrigin(int client, int type, int pet)
{
	float scale = Pet_Drawn(type, Pet_Scale(client, type));
	if (scale > 0.0)
	{
		char value[16];
		FormatEx(value, sizeof value, "%.3f 0", scale);
		SetVariantString(value);
		AcceptEntityInput(pet, "SetModelScale");
		SetEntPropFloat(pet, Prop_Send, "m_flModelScale", scale);
	}
	SetEntPropEnt(pet, Prop_Send, "m_hLightingOrigin", client);
}

/** The player's skin, size and dye on a new pet entity. */
void PetLook(int client, int type, int pet)
{
	Parts_Skin(pet, type, Pet_Skin(client, type));
	float scale = Pet_Drawn(type, Pet_Scale(client, type));
	if (scale > 0.0)
		SetEntPropFloat(pet, Prop_Send, "m_flModelScale", scale);
	if (g_Pet[type].lift < 0.0)
		LowOrigin(client, type, pet);
	SetEntityRenderMode(pet, RENDER_TRANSADD);
	ApplyDye(client, pet);
	LowPerf_Hook(client, pet);
	Copy_Hook(client, pet);
}

void ApplyDye(int client, int pet)
{
	int type = PetType(client);
	if (type == 0 || !g_Pet[type].canBeColored)
		return;
	if (Pet_IsItem(client))
	{
		int rgb[3];
		if (Pet_Colour(client, type, rgb))
			SetEntityRenderColor(pet, rgb[0], rgb[1], rgb[2], 255);
		else
			SetEntityRenderColor(pet, 255, 255, 255, 255);
		return;
	}
	bool red = Copy_Team(client) == view_as<int>(TFTeam_Red);
	switch (Copy_Dye(client))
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

/** OnGameFrame: a walking pet every tick, a flying one when it is its turn (Move_Turn). */
void PetThink(int client)
{
	int pet = PetEntity(client);
	int type = PetType(client);
	if (pet == -1)
		return;
	bool hidden = PetUnseen(client);
	PetHide(client, pet, hidden || Acts_Gone(client));
	if (hidden || type == 0)
	{
		if (g_Walk[client])
			Look_Drop(client, pet);
		else
			Move_Halt(client, pet);
		return;
	}
	if (g_Walk[client])
		Npc_Think(client, pet, type);
	else if (!Npc_TryWalk(client, pet, type))
		Move_Think(client, pet, type);
}

/** From where a pet's feet must be to where its entity must be, for a model with its origin elsewhere ("feet"). */
void FeetTo(int client, int type, const float ang[3], float pos[3])
{
	float ahead[3], right[3], up[3], scale = g_Pet[type].modelScale * Pet_Size(client);
	GetAngleVectors(ang, ahead, right, up);
	for (int i = 0; i < 3; i++)
		pos[i] -= (ahead[i] * g_Pet[type].feet[0] - right[i] * g_Pet[type].feet[1] + up[i] * g_Pet[type].feet[2]) * scale;
}

/** The mood particle, or the effect of an item, follows the pet, and so does its title (title.sp). */
void MoveParticle(int client, const float pos[3], const float ang[3])
{
	int particle = g_ParticleRef[client] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(g_ParticleRef[client]);
	if (particle > MaxClients)
	{
		float above[3], turned[3];
		above = pos;
		turned = ang;
		Title_EffectAt(client, above, turned);
		TeleportEntity(particle, above, turned, NULL_VECTOR);
	}
	Title_Move(client, pos);
}

/** What the pet does now: a walking pet's animation (a flying one's is in anim.sp) and the jump sound. */
void SetPetState(int client, int pet, int type, int status)
{
	if (g_State[client] == status)
		return;
	g_State[client] = status;
	if (g_Walk[client])
		Npc_Sequence(client, pet, status);
	if (status == STATE_JUMPING && g_Pet[type].soundJump[0] != '\0')
	{
		float pos[3];
		GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
		PetSound(client, g_Pet[type].soundJump, pos, pet, 0.13, g_Pet[type].pitch);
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
		PetSound(client, sound, pos, pet, 0.5, g_Pet[type].pitch);
}

public Action Timer_Sound(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		// TF2 can spawn a leaving player after OnClientDisconnect: their slot must not keep this timer or pet (#1576).
		for (int i = 1; i <= MaxClients; i++)
		{
			if (g_SoundTimer[i] != timer)
				continue;
			g_SoundTimer[i] = null;
			KillPet(i, false);
		}
		return Plugin_Stop;
	}
	g_SoundTimer[client] = null;
	int pet = PetEntity(client);
	if (pet == -1)
		return Plugin_Stop;
	float pos[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	if (!g_PetHidden[client])
	{
		IdleSound(client, pet, pos);
		Age_Party(client, pos);
	}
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
	MakeParticle(client, pet, effect);
}

void MakeParticle(int client, int pet, const char[] effect)
{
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
	LowPerf_Hook(client, particle);
	g_ParticleRef[client] = EntIndexToEntRef(particle);
}

/** Takes the effects and titles of pets that are items away: they go before the parts and the pets when edicts are low (#909). */
void DropEffects()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Item_Filled(i))
			DropEffect(i);
	}
}

void DropEffect(int client)
{
	int particle = g_ParticleRef[client] == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(g_ParticleRef[client]);
	if (particle > MaxClients)
		Titan_EndEffect(particle);
	g_ParticleRef[client] = INVALID_ENT_REFERENCE;
	Title_Remove(client);
}

/** A one-off particle effect at `pos` for everyone who may see the pet of `client`. */
void ParticleAt(const char[] effect, const float pos[3], int client)
{
	int viewers[MAXPLAYERS + 1];
	int count = Pet_Viewers(client, viewers);
	ParticleTo(effect, pos, viewers, count);
}

/** A one-off particle effect at `pos` for these players; nothing when the game does not know it. */
void ParticleTo(const char[] effect, const float pos[3], const int[] viewers, int count)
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
	TE_Send(viewers, count);
}

/** Removes the player's pet and particle when they still exist; never touches an entity by an old index.
    ending: from OnPluginEnd. A walking pet then stays for CBaseNPC, which removes it with its factory right after.
    "Kill" only marks it, and the server crashed when it deleted the pet after the factory was gone (#1767). */
void KillPet(int client, bool effect, bool ending = false)
{
	int pet = PetEntity(client);
	Acts_Remove(client);
	Hats_Remove(client);
	if (pet > MaxClients)
	{
		if (effect && !g_PetHidden[client])
		{
			float pos[3];
			GetEntPropVector(pet, Prop_Send, "m_vecOrigin", pos);
			ParticleAt("ExplosionCore_MidAir", pos, client);
		}
		if (!ending || !Npc_Owns(pet))
			AcceptEntityInput(pet, "Kill");
	}
	DropEffect(client);
	ForgetPet(client);
}

void ForgetPet(int client)
{
	g_PetRef[client] = INVALID_ENT_REFERENCE;
	g_ParticleRef[client] = INVALID_ENT_REFERENCE;
	g_State[client] = STATE_NONE;
	g_PetHidden[client] = false;
	Title_Forget(client);
	Hats_Forget(client);
	Npc_Forget(client);
	Acts_Forget(client);
}

void SaveInt(Cookie cookie, int client, int value)
{
	char text[16];
	IntToString(value, text, sizeof text);
	cookie.Set(client, text);
}
