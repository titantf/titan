// pets_tf2: the parts of a pet that does things (acts.sp): other models on its bones, or a toy standing loose.
// And the wheels of a vehicle that has them in its own model, and the bodygroups that go with a skin.

#define WHEEL_MOST 0.3   // of a turn in one move
#define WHEEL_TURN 120.0 // degrees a second that take its front wheels all the way

/** The parts that a pet does not have yet; the rest wait for Parts_Keep while edicts are short. */
void Parts_Add(int client, int pet, int type)
{
	char model[PLATFORM_MAX_PATH], anim[NAME_LEN];
	for (int n = 1; n <= g_Pet[type].parts; n++)
	{
		if (Parts_Get(client, n - 1) != -1)
			continue;
		if (!Acts_Text("part", type, n, model, sizeof model) || !Acts_Text("partanim", type, n, anim, sizeof anim))
			continue;
		int part = Parts_New(client, pet, type, model, anim, n - 1, true);
		if (part == -1)
			return;
		int rgb[3];
		if (Pet_Colour(client, type, rgb)) // an item has its colour on every part
		{
			SetEntityRenderMode(part, RENDER_TRANSADD);
			SetEntityRenderColor(part, rgb[0], rgb[1], rgb[2], 255);
		}
		if (g_Pet[type].partShow[n - 1] == PART_MOVING)
			ShowPart(client, n - 1, false);
		if (g_Pet[type].partRate[n - 1] > 0.0)
			PartRate(client, n - 1, part, 0.0);
	}
}

/** Timer_Missing: the parts it could not have at its spawn, or that went while edicts were short (Acts_DropIfLow). */
void Parts_Keep(int client)
{
	int type = PetType(client), pet = PetEntity(client);
	if (type != 0 && pet != -1 && g_Pet[type].parts > 0 && !PetIsHidden(client)) // new parts are drawn
		Parts_Add(client, pet, type);
}

/** A pet's skin, and the bodygroups of its model that are on with it: the laurels and star of a rank (#2673). */
void Parts_Skin(int pet, int type, int skin)
{
	SetEntProp(pet, Prop_Send, "m_nSkin", skin);
	SetEntProp(pet, Prop_Send, "m_nBody", g_Pet[type].body);
	char groups[NAME_LEN], code[256];
	if (!Acts_Text("groups", type, skin, groups, sizeof groups) || groups[0] == '\0')
		return;
	FormatEx(code, sizeof code, "foreach(n in split(\"%s\",\" \")){local g=self.FindBodygroupByName(n);if(g>=0)self.SetBodygroup(g,1)}", groups);
	SetVariantString(code);
	AcceptEntityInput(pet, "RunScriptCode");
}

/** The entity in slot `n` of the player's pet, or -1. */
int Parts_Get(int client, int n)
{
	int ref = g_Act[client].part[n];
	int part = ref == 0 || ref == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(ref);
	return part > MaxClients ? part : -1;
}

/** `count` more parts fit: each leaves ACT_ROOM more free edicts than a pet. */
bool Parts_Room(int count)
{
	return FreeEdicts() - count >= (g_MvM ? PET_RESERVE_MVM : PET_RESERVE) + ACT_ROOM;
}

/** A new entity in slot `n`, on the pet's bones or loose at its place; -1 while edicts are short. */
int Parts_New(int client, int pet, int type, const char[] model, const char[] anim, int n, bool merge)
{
	if (!Parts_Room(1))
		return -1;
	int part = CreateEntityByName("prop_dynamic_override");
	if (part <= MaxClients)
		return -1;
	UsedEdict();
	PrecacheModel(model);
	SetEntityModel(part, model);
	DispatchKeyValue(part, "targetname", "tf2_pet_part");
	DispatchKeyValue(part, "solid", "0");
	float pos[3], ang[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	GetEntPropVector(pet, Prop_Data, "m_angRotation", ang);
	TeleportEntity(part, pos, ang, NULL_VECTOR);
	DispatchSpawn(part);
	float scale = Pet_Scale(client, type);
	if (scale > 0.0)
		SetEntPropFloat(part, Prop_Send, "m_flModelScale", scale);
	SetEntProp(part, Prop_Send, "m_nSkin", GetEntProp(pet, Prop_Send, "m_nSkin"));
	if (merge)
	{
		SetVariantString("!activator");
		AcceptEntityInput(part, "SetParent", pet, part);
		SetEntProp(part, Prop_Send, "m_fEffects", GetEntProp(part, Prop_Send, "m_fEffects") | EF_MERGE);
	}
	Parts_Anim(part, anim);
	LowPerf_Hook(client, part);
	Copy_Hook(client, part);
	g_Act[client].part[n] = EntIndexToEntRef(part);
	g_Act[client].shown[n] = true;
	g_Act[client].joined[n] = false;
	g_Act[client].rate[n] = 1.0;
	return part;
}

void Parts_Anim(int part, const char[] anim)
{
	if (anim[0] == '\0')
		return;
	SetVariantString(anim);
	AcceptEntityInput(part, "SetAnimation");
}

static void PartRate(int client, int n, int part, float rate)
{
	if (FloatAbs(rate - g_Act[client].rate[n]) < (rate == 0.0 ? 0.01 : 0.25))
		return;
	g_Act[client].rate[n] = rate;
	SetEntPropFloat(part, Prop_Send, "m_flPlaybackRate", rate);
}

static void Draw(int entity, bool draw)
{
	int effects = GetEntProp(entity, Prop_Send, "m_fEffects");
	SetEntProp(entity, Prop_Send, "m_fEffects", draw ? effects & ~PET_EF_NODRAW : effects | PET_EF_NODRAW);
}

static void ShowPart(int client, int n, bool show)
{
	if (g_Act[client].shown[n] == show)
		return;
	g_Act[client].shown[n] = show;
	int part = Parts_Get(client, n);
	if (part != -1)
		Draw(part, show);
}

/** PetHide: the parts are drawn, or not, with their pet. */
void Acts_Hide(int client, bool hide)
{
	for (int n = 0; n < ACT_PARTS; n++)
	{
		int part = Parts_Get(client, n);
		if (part != -1)
			Draw(part, !hide && g_Act[client].shown[n]);
	}
}

void Parts_Remove(int client, int n)
{
	int part = Parts_Get(client, n);
	if (part != -1)
		RemoveEntity(part);
	g_Act[client].part[n] = 0;
}

/** KillPet: the parts and the toy go with the pet. */
void Acts_Remove(int client)
{
	for (int n = 0; n < ACT_PARTS; n++)
		Parts_Remove(client, n);
}

/** Every few seconds: while edicts are short the parts go first, the pets stay (room.sp). */
void Acts_DropIfLow()
{
	int room = FreeEdicts() - (g_MvM ? PET_REMOVE_MVM : PET_REMOVE);
	Hats_DropIfLow(room);
	if (room <= 2 * ACT_ROOM)
		DropEffects();
	if (room > ACT_ROOM)
		return;
	for (int i = 1; i <= MaxClients; i++)
	{
		Acts_Remove(i);
		g_Act[i].outfit = 0; // Mini_Dress puts it on again when there is room
	}
}

void Parts_Think(int client, int type, int state, float speed)
{
	bool moves = state != STATE_IDLE;
	for (int n = 0; n < g_Pet[type].parts; n++)
	{
		int part = Parts_Get(client, n);
		if (part == -1)
			continue;
		if (g_Pet[type].partShow[n] != PART_ALWAYS)
			ShowPart(client, n, moves == (g_Pet[type].partShow[n] == PART_MOVING));
		if (g_Pet[type].partRate[n] > 0.0) // tracks roll with the ground
		{
			float rate = speed / g_Pet[type].partRate[n];
			PartRate(client, n, part, speed < 10.0 ? 0.0 : (rate > 8.0 ? 8.0 : rate));
		}
		char join[NAME_LEN];
		if ((g_Act[client].joined[n] || g_Anim[client].kind != ANIM_BASE) && Acts_Text("partjoin", type, n + 1, join, sizeof join))
		{
			bool joins = g_Anim[client].kind != ANIM_BASE && StrEqual(join, g_Anim[client].name, false);
			if (joins != g_Act[client].joined[n])
			{
				g_Act[client].joined[n] = joins;
				if (!joins)
					Acts_Text("partanim", type, n + 1, join, sizeof join);
				Parts_Anim(part, join);
			}
		}
	}
}

static float g_Wheel[MAXPLAYERS + 1]; // how far the wheels are round, 0 to 1
static float g_Steer[MAXPLAYERS + 1]; // -1 = all the way to the left, 1 = to the right

/** A vehicle with wheels of its own ("wheels"): they roll as fast as it goes and steer the way it turns. */
void Wheels_Think(int client, int pet, int type, float speed, float turning, float step)
{
	float steer = speed < 5.0 ? 0.0 : turning / -WHEEL_TURN;
	steer = steer < -1.0 ? -1.0 : (steer > 1.0 ? 1.0 : steer);
	if (speed < 1.0 && FloatAbs(steer - g_Steer[client]) < 0.02)
		return;
	g_Steer[client] += (steer - g_Steer[client]) * 0.3;
	if (g_Pet[type].wheels[1] > 0.0)
		SetEntPropFloat(pet, Prop_Send, "m_flPoseParameter", 0.5 + 0.5 * g_Steer[client], RoundToNearest(g_Pet[type].wheels[1]));
	float radius = g_Pet[type].wheels[0] * g_Pet[type].modelScale * Pet_Size(client);
	if (radius > 0.0)
	{
		// Players see a wheel turn the short way round between two moves, so it never turns half way in one.
		float part = speed * step / (6.2832 * radius);
		g_Wheel[client] += part > WHEEL_MOST ? WHEEL_MOST : part;
		g_Wheel[client] -= float(RoundToFloor(g_Wheel[client]));
		for (int i = 0; i < 4; i++)
			SetEntPropFloat(pet, Prop_Send, "m_flPoseParameter", g_Wheel[client], RoundToNearest(g_Pet[type].wheels[2]) + i);
	}
	// Players take new poses with a new animation time only, and a still animation has the same one for ever. A walking
	// pet's own think writes it; another time would slow its animation down.
	if (!g_Walk[client])
		SetEntPropFloat(pet, Prop_Data, "m_flAnimTime", GetGameTime());
	ChangeEdictState(pet);
}
