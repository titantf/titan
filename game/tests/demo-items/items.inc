// The entities of demo-items.sp, made as our plugins make them: titles letter by letter, trails, a pet and the glow.

static const char g_sTitle[] = "ABCDEFGHIJKLMNOPQRSTUVWX"; // one entity a letter
static const char g_sPoints[PARTICLES][] = { "foot_L", "foot_R", "weapon_bone_L", "weapon_bone", "flag", "head", "" };
static const char g_sEffects[PARTICLES][] =
{
	"unusual_gildedsnowflakes_parent_white", "unusual_celestialdial_green_parent", "unusual_spaceorbit_parent",
	"unusual_aurora_green_parent", "unusual_cryogenic_parent", "unusual_autumnbreeze_parent", "superrare_confetti_green"
};
static const char g_sHatEffects[PET_PROPS][] = { "superrare_burning1", "unusual_storm", "superrare_plasma1" };
static const char g_sPetEffect[] = "superrare_beams1_newstyle"; // pets_tf2/pet.sp
static const char g_sPetModel[] = "models/player/scout.mdl";    // a Mini-Me pet
static const char g_sPetParts[PET_PROPS][] =
{
	"models/player/items/all_class/xms_santa_hat_scout.mdl",
	"models/player/items/all_class/ghostly_gibus_scout.mdl",
	"models/player/items/all_class/all_class_reddit_scout_hat.mdl"
};
#define PET_SCALE 0.7
#define PET_HAT_WIDTH 5.0
static const char g_sItemTrail[] = "materials/sprites/spotlight.vmt";
static const char g_sPlusTrail[] = "materials/sprites/laserbeam.vmt";

int g_iSent[MAXPLAYERS + 1][LETTERS]; // the colour each letter has
float g_flLetterAt[LETTERS];
float g_vPet[MAXPLAYERS + 1][3];      // where the pet's effect and title were put last

void Items_Precache()
{
	Model_Ready(g_sPetModel);
	char model[80];
	for (int i = 0; i < PET_PROPS; i++)
	{
		Model_Ready(g_sPetParts[i]);
		MiniHat_Model(i, model, sizeof(model));
		Model_Ready(model);
		Titan_PrecacheParticle(g_sHatEffects[i]);
	}
	for (int i = 0; i < PARTICLES; i++)
	{
		Titan_PrecacheParticle(g_sEffects[i]);
	}
	Titan_PrecacheParticle(g_sPetEffect);
	PrecacheModel(g_sItemTrail);
	PrecacheModel(g_sPlusTrail);
}

static void Model_Ready(const char[] model)
{
	if (!FileExists(model, true) || PrecacheModel(model) == 0)
	{
		PrintToServer("DC missing %s", model);
	}
}

/** A new entity of ours, not spawned yet, or -1. */
static int Item_New(const char[] classname)
{
	int entity = GetMaxEntities() - GetEntityCount() > EDICTS_FREE ? CreateEntityByName(classname) : -1;
	if (entity <= MaxClients)
	{
		g_iShort++;
		return -1;
	}
	DispatchKeyValue(entity, "targetname", ITEM_NAME);
	return entity;
}

static int Text_New(const char[] message, float size, float spacing, const float pos[3])
{
	int text = Item_New("point_worldtext"); // the keys of Titan_CreateWorldTextAt (worldtext.inc)
	if (text == -1)
	{
		return -1;
	}
	char value[32];
	DispatchKeyValue(text, "message", message);
	FormatEx(value, sizeof(value), "%.1f", size);
	DispatchKeyValue(text, "textsize", value);
	DispatchKeyValue(text, "font", "0");
	DispatchKeyValue(text, "orientation", "1");
	DispatchKeyValue(text, "rainbow", "0");
	if (spacing != 0.0)
	{
		FormatEx(value, sizeof(value), "%.4f", spacing);
		DispatchKeyValue(text, "textspacingX", value);
	}
	DispatchKeyValue(text, "color", "255 255 255 255");
	DispatchSpawn(text);
	TeleportEntity(text, pos, NULL_VECTOR, NULL_VECTOR);
	return text;
}

static int Particle_New(const char[] effect, const float pos[3])
{
	int particle = Item_New("info_particle_system");
	if (particle == -1)
	{
		return -1;
	}
	DispatchKeyValue(particle, "effect_name", effect);
	DispatchSpawn(particle);
	TeleportEntity(particle, pos, NULL_VECTOR, NULL_VECTOR);
	ActivateEntity(particle);
	AcceptEntityInput(particle, "Start");
	return particle;
}

static int Prop_New(const char[] model, float scale, const float pos[3])
{
	int prop = Item_New("prop_dynamic_override");
	if (prop == -1)
	{
		return -1;
	}
	DispatchKeyValue(prop, "model", model);
	DispatchKeyValue(prop, "solid", "0");
	DispatchSpawn(prop);
	SetEntPropFloat(prop, Prop_Send, "m_flModelScale", scale);
	TeleportEntity(prop, pos, NULL_VECTOR, NULL_VECTOR);
	return prop;
}

/* ---------------------------------- Titles --------------------------------- */

void Titles_Give(int client)
{
	char part[64];
	float spacing, pos[3];
	GetClientAbsOrigin(client, pos);
	pos[2] += Titan_OverheadTextHeight(1.0, false);
	for (int i = 0; i < LETTERS; i++)
	{
		Titan_LetterLayout(g_sTitle, i, part, sizeof(part), spacing, g_flLetterAt[i]);
		int text = Text_New(part, Titan_OverheadTextSize(1.0), spacing, pos);
		if (text != -1)
		{
			Titan_SetParent(client, text);
			g_iItem[client][i] = EntIndexToEntRef(text);
			g_iSent[client][i] = 0;
		}
	}
}

public Action Timer_Titles(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!(g_iWears[client] & (1 << Kind_Titles)))
		{
			continue;
		}
		for (int i = 0; i < LETTERS; i++)
		{
			int text = EntRefToEntIndex(g_iItem[client][i]);
			if (text <= MaxClients)
			{
				continue;
			}
			int rgb[3], color[4];
			Titan_ShimmerLetterColor(TITAN_SHIMMER_PLUS, GetGameTime(), g_flLetterAt[i], rgb);
			int packed = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
			if (packed == g_iSent[client][i])
			{
				continue;
			}
			g_iSent[client][i] = packed;
			color[0] = rgb[0];
			color[1] = rgb[1];
			color[2] = rgb[2];
			color[3] = 255;
			Titan_SetWorldTextColor(text, color);
			g_iChanges++;
		}
	}
	return Plugin_Continue;
}

/* ---------------------------------- Trails --------------------------------- */

void Trails_Give(int client)
{
	float pos[3];
	GetClientAbsOrigin(client, pos);
	for (int i = 0; i < PARTICLES; i++)
	{
		int particle = Particle_New(g_sEffects[i], pos);
		if (particle != -1)
		{
			Titan_SetParent(client, particle, g_sPoints[i]);
			g_iItem[client][AT_TRAILS + i] = EntIndexToEntRef(particle);
		}
	}
	pos[2] += 10.0;
	for (int i = 0; i < SPRITES; i++)
	{
		int trail = Item_New("env_spritetrail");
		if (trail == -1)
		{
			continue;
		}
		bool plus = i == 1; // titan-plus/trail.sp, else titan-effects/trail.sp
		DispatchKeyValueFloat(trail, "lifetime", plus ? 3.0 : 1.0);
		DispatchKeyValueFloat(trail, "endwidth", 6.0);
		DispatchKeyValueFloat(trail, "startwidth", 15.0);
		DispatchKeyValue(trail, "spritename", plus ? g_sPlusTrail : g_sItemTrail);
		DispatchKeyValue(trail, "renderamt", "255");
		DispatchKeyValue(trail, "rendercolor", plus ? "255 128 0" : "255 255 255 255");
		DispatchKeyValue(trail, "rendermode", plus ? "1" : "5");
		DispatchSpawn(trail);
		TeleportEntity(trail, pos, NULL_VECTOR, NULL_VECTOR);
		Titan_SetParent(client, trail);
		if (!plus)
		{
			SetEntPropFloat(trail, Prop_Send, "m_flTextureRes", 0.05);
		}
		g_iItem[client][AT_TRAILS + PARTICLES + i] = EntIndexToEntRef(trail);
	}
}

/* ----------------------------------- Pet ----------------------------------- */

void Pet_Give(int client)
{
	float pos[3], at[3], top, scale, none[3];
	char model[80];
	Pet_Spot(client, pos);
	int pet = Prop_New(g_sPetModel, PET_SCALE, pos);
	if (pet == -1)
	{
		return;
	}
	g_iItem[client][AT_PET] = EntIndexToEntRef(pet);
	SetEntityRenderMode(pet, RENDER_TRANSADD);
	SetVariantString("Run_MELEE");
	AcceptEntityInput(pet, "SetAnimation");
	SetVariantString("self.SetMoveType(8, 0)"); // noclip, set by the engine: only so it carries the pet (pets_tf2/move.sp)
	AcceptEntityInput(pet, "RunScriptCode");
	for (int i = 0; i < PET_PROPS; i++)
	{
		int part = Prop_New(g_sPetParts[i], PET_SCALE, pos);
		if (part != -1)
		{
			Titan_MergeOnto(pet, part, 1); // EF_BONEMERGE
			g_iItem[client][AT_PET_PART + i] = EntIndexToEntRef(part);
		}
		MiniHat_Model(i, model, sizeof(model));
		MiniHat_Place(i, PET_HAT_WIDTH, top, scale, at);
		int hat = Prop_New(model, scale, pos);
		if (hat == -1)
		{
			continue;
		}
		Titan_SetParent(pet, hat, "head");
		TeleportEntity(hat, at, none, NULL_VECTOR);
		g_iItem[client][AT_PET_HAT + i] = EntIndexToEntRef(hat);
		int flame = Particle_New(g_sHatEffects[i], pos);
		if (flame != -1)
		{
			MiniHat_Middle(i, scale, at);
			Titan_SetParent(hat, flame);
			TeleportEntity(flame, at, none, NULL_VECTOR);
			g_iItem[client][AT_HAT_EFFECT + i] = EntIndexToEntRef(flame);
		}
	}
	int effect = Particle_New(g_sPetEffect, pos);
	if (effect != -1)
	{
		g_iItem[client][AT_PET_EFFECT] = EntIndexToEntRef(effect);
	}
	int title = Text_New("Pet of a bot", 8.0, 0.0, pos);
	if (title != -1)
	{
		g_iItem[client][AT_PET_TITLE] = EntIndexToEntRef(title);
	}
	g_vPet[client] = none;
}

/** Behind the player and to one side. */
static void Pet_Spot(int client, float pos[3])
{
	float ang[3], ahead[3], right[3];
	GetClientEyeAngles(client, ang);
	ang[0] = 0.0;
	GetAngleVectors(ang, ahead, right, NULL_VECTOR);
	GetClientAbsOrigin(client, pos);
	for (int i = 0; i < 3; i++)
	{
		pos[i] += (client % 2 == 0 ? 50.0 : -50.0) * right[i] - 30.0 * ahead[i];
	}
}

/**
 * The engine carries the pet every tick with a velocity that is set every third one, as pets_tf2 does. Its effect and
 * title have no parent and are moved each tick, as those of a walking pet are (MoveParticle, pets_tf2/pet.sp).
 */
void Pet_Move(int client, int tick)
{
	int pet = EntRefToEntIndex(g_iItem[client][AT_PET]);
	if (pet <= MaxClients || !IsClientInGame(client))
	{
		return;
	}
	float at[3], want[3], carry[3], ang[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", at);
	if (GetVectorDistance(at, g_vPet[client], true) >= 0.01)
	{
		g_vPet[client] = at;
		want = at;
		want[2] += 4.0;
		Item_Move(client, AT_PET_EFFECT, want);
		want[2] = at[2] + 85.0 * PET_SCALE;
		Item_Move(client, AT_PET_TITLE, want);
		g_iChanges++;
	}
	if (tick % MOVE_TICKS != client % MOVE_TICKS)
	{
		return;
	}
	Pet_Spot(client, want);
	GetClientEyeAngles(client, ang);
	ang[0] = 0.0;
	ang[2] = 0.0;
	if (GetVectorDistance(at, want) > 500.0)
	{
		TeleportEntity(pet, want, ang, carry);
		return;
	}
	for (int i = 0; i < 3; i++)
	{
		carry[i] = (want[i] - at[i]) * 0.2 / (GetTickInterval() * MOVE_TICKS);
	}
	TeleportEntity(pet, NULL_VECTOR, ang, carry);
}

static void Item_Move(int client, int item, const float pos[3])
{
	int entity = EntRefToEntIndex(g_iItem[client][item]);
	if (entity > MaxClients)
	{
		TeleportEntity(entity, pos, NULL_VECTOR, NULL_VECTOR);
		g_iChanges++;
	}
}

/* ----------------------------------- Glow ---------------------------------- */

void Glow_Give(int client)
{
	int glow = Item_New("tf_glow");
	if (glow == -1)
	{
		return;
	}
	// It finds its target by name as it spawns: the player gets one for that moment (titan-cosmetics/glow.sp).
	char before[128], name[40];
	GetEntPropString(client, Prop_Data, "m_iName", before, sizeof(before));
	FormatEx(name, sizeof(name), "dc_glow_%d", client);
	DispatchKeyValue(client, "targetname", name);
	DispatchKeyValue(glow, "target", name);
	DispatchKeyValue(glow, "GlowColor", "255 0 0 255");
	DispatchKeyValue(glow, "Mode", "0");
	DispatchSpawn(glow);
	DispatchKeyValue(client, "targetname", before);
	AcceptEntityInput(glow, "Enable");
	g_iItem[client][AT_GLOW] = EntIndexToEntRef(glow);
}

public Action Timer_Glow(Handle timer)
{
	int color[4];
	color[3] = 255;
	for (int client = 1; client <= MaxClients; client++)
	{
		int glow = EntRefToEntIndex(g_iItem[client][AT_GLOW]);
		if (glow <= MaxClients)
		{
			continue;
		}
		for (int i = 0; i < 3; i++)
		{
			color[i] = RoundToNearest(Cosine(GetGameTime() + float(client + 2 * i)) * 127.5 + 127.5);
		}
		SetVariantColor(color);
		AcceptEntityInput(glow, "SetGlowColor");
		AcceptEntityInput(glow, "Enable");
		g_iChanges++;
	}
	return Plugin_Continue;
}
