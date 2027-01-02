// The marker and the glow of a weapon on the ground (titantf/titan#1454): only
// players who can take the weapon see them, the weapon itself everyone sees.
// Used by titan-robotweapons (robot and giant weapons) and titan-legends (the
// signature weapons).
//
// The plugin says for every player, on each of its ticks, whether they can take
// drop `i` (TitanGround_See). So a new class or team, a respawn, or a weapon
// taken or lost shows or hides both at once. It also says which drop the
// player's pickup key takes now (TitanGround_Near, #1348): its label names the
// key.
//
// The glow is a tf_glow, which the game sends to every client. Its SetTransmit
// hook keeps it from the others; the game only asks the hook while the
// always-transmit flag is off (as in titan-hud/overhead.sp).
//
// Its name floats over it in the colour of its rarity (#1661), a custom weapon's
// with its wear: one point_worldtext per weapon, for everyone within
// TITAN_GROUND_NAME_RANGE. The marker of those who can take it is above the name.
// Without room for the entity there is no name, and the marker is where it was.
#if defined _titan_ground_weapon_included
 #endinput
#endif
#define _titan_ground_weapon_included

#include <sdktools>
#include <sdkhooks>
#include <titan/common/worldtext>
#include <titan/weapon-rarity>

/** Most weapons one plugin has on the ground at once. */
#define TITAN_GROUND_MAX 8
/** The name: how far it is sent, how often that is looked at, its letters and its height over a weapon of normal size. */
#define TITAN_GROUND_NAME_RANGE   1000.0
#define TITAN_GROUND_NAME_SECONDS 0.5
#define TITAN_GROUND_NAME_SIZE    6.0
#define TITAN_GROUND_NAME_HEIGHT  22.0
/** The marker without a name under it, and how much higher than the name it is with one. */
#define TITAN_GROUND_MARK_HEIGHT  24.0
#define TITAN_GROUND_MARK_OVER    12.0

enum struct TitanGroundMark
{
	int prop;
	int glow;
	/** The name over it (reference), and how high the marker is over the weapon. */
	int name;
	float mark;
	/** When the players near enough for the name are looked up again. */
	float look;
	/** Annotation id, one per drop. */
	int id;
	/** Seconds the label stays on a player's screen, and when the weapon vanishes. */
	float label;
	float expires;
	char text[96];
	bool sees[MAXPLAYERS + 1];
	/** In reach: the player's pickup key takes this one. */
	bool near[MAXPLAYERS + 1];
	/** Close enough to get its name. */
	bool reads[MAXPLAYERS + 1];
}

static TitanGroundMark s_Ground[TITAN_GROUND_MAX];

/**
 * Weapon `prop` (targetname `target`), drawn at `scale`, lies on the ground as drop `i` for `life` seconds, with `name`
 * over it. Nobody sees its glow and label yet.
 */
stock void TitanGround_Open(int i, int prop, const char[] target, int id, const char[] text, float label, float life,
	const char[] name, TitanWeaponRarity rarity, float scale)
{
	s_Ground[i].prop = EntIndexToEntRef(prop);
	s_Ground[i].glow = INVALID_ENT_REFERENCE;
	s_Ground[i].id = id;
	s_Ground[i].label = label;
	s_Ground[i].expires = GetGameTime() + life;
	strcopy(s_Ground[i].text, sizeof(TitanGroundMark::text), text);
	for (int client = 0; client <= MaxClients; client++)
	{
		s_Ground[i].sees[client] = false;
		s_Ground[i].near[client] = false;
		s_Ground[i].reads[client] = false;
	}
	TitanGround_Name(i, prop, name, rarity, scale);
	int glow = CreateEntityByName("tf_glow");
	if (glow <= MaxClients || !IsValidEntity(glow))
	{
		return;
	}
	DispatchKeyValue(glow, "target", target);
	char color[24];
	TitanRarity_Glow(rarity, color, sizeof(color));
	DispatchKeyValue(glow, "GlowColor", color);
	DispatchKeyValue(glow, "Mode", "0");
	DispatchSpawn(glow);
	AcceptEntityInput(glow, "Enable");
	s_Ground[i].glow = EntIndexToEntRef(glow);
	SDKHook(glow, SDKHook_SetTransmit, TitanGround_OnTransmit);
	TitanGround_AskHook(glow);
}

/** The name over the weapon, which only turns: nothing has to move with it. */
static void TitanGround_Name(int i, int prop, const char[] name, TitanWeaponRarity rarity, float scale)
{
	s_Ground[i].name = INVALID_ENT_REFERENCE;
	s_Ground[i].mark = TITAN_GROUND_MARK_HEIGHT;
	s_Ground[i].look = 0.0;
	float pos[3];
	GetEntPropVector(prop, Prop_Send, "m_vecOrigin", pos);
	float height = TITAN_GROUND_NAME_HEIGHT * (scale > 1.0 ? scale : 1.0);
	pos[2] += height;
	int rgb = TitanRarity_Color(rarity);
	int color[4];
	color[0] = (rgb >> 16) & 0xFF;
	color[1] = (rgb >> 8) & 0xFF;
	color[2] = rgb & 0xFF;
	color[3] = 255;
	int text = Titan_CreateWorldTextAt(pos, name, TITAN_GROUND_NAME_SIZE, color);
	if (text <= MaxClients)
	{
		return;
	}
	s_Ground[i].name = EntIndexToEntRef(text);
	s_Ground[i].mark = height + TITAN_GROUND_MARK_OVER;
	SDKHook(text, SDKHook_SetTransmit, TitanGround_OnNameTransmit);
	TitanGround_AskHook(text);
}

/** Drop `i` has its name over it (there was room for the entity). */
stock bool TitanGround_HasName(int i)
{
	return EntRefToEntIndex(s_Ground[i].name) > MaxClients;
}

/** Who is close enough to drop `i` for its name, for the next TITAN_GROUND_NAME_SECONDS. */
static void TitanGround_FindReaders(int i, int name)
{
	float at[3], from[3];
	GetEntPropVector(name, Prop_Data, "m_vecAbsOrigin", at);
	for (int client = 1; client <= MaxClients; client++)
	{
		s_Ground[i].reads[client] = false;
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			GetClientAbsOrigin(client, from);
			s_Ground[i].reads[client] = GetVectorDistance(at, from, true) <= TITAN_GROUND_NAME_RANGE * TITAN_GROUND_NAME_RANGE;
		}
	}
}

/** The player can take drop `i` or not: on a change its label comes or goes, the glow follows. */
stock void TitanGround_See(int i, int client, bool sees)
{
	if (s_Ground[i].sees[client] == sees)
	{
		return;
	}
	s_Ground[i].sees[client] = sees;
	s_Ground[i].near[client] = false;
	if (!IsClientInGame(client) || IsFakeClient(client))
	{
		return;
	}
	if (sees)
	{
		TitanGround_Label(i, client);
	}
	else
	{
		TitanGround_Unlabel(i, client);
	}
}

/** The player's pickup key takes drop `i` now, or not any more: the label names the key while it does. */
stock void TitanGround_Near(int i, int client, bool near)
{
	if (!s_Ground[i].sees[client] || s_Ground[i].near[client] == near)
	{
		return;
	}
	s_Ground[i].near[client] = near;
	if (IsClientInGame(client) && !IsFakeClient(client))
	{
		TitanGround_Label(i, client);
	}
}

/** The player sees the glow and the label of drop `i`. */
stock bool TitanGround_Sees(int i, int client)
{
	return s_Ground[i].sees[client];
}

/** Every tick of the drop: the game sets the always-transmit flag of its entities again on some changes. */
stock void TitanGround_Tick(int i)
{
	int glow = EntRefToEntIndex(s_Ground[i].glow);
	if (glow > MaxClients)
	{
		TitanGround_AskHook(glow);
	}
	int name = EntRefToEntIndex(s_Ground[i].name);
	if (name > MaxClients)
	{
		TitanGround_AskHook(name);
		if (GetGameTime() >= s_Ground[i].look)
		{
			s_Ground[i].look = GetGameTime() + TITAN_GROUND_NAME_SECONDS;
			TitanGround_FindReaders(i, name);
		}
	}
}

/** Drop `i` is gone: its glow, its name and every label with it. */
stock void TitanGround_Close(int i)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		TitanGround_See(i, client, false);
	}
	int glow = EntRefToEntIndex(s_Ground[i].glow);
	if (glow > MaxClients)
	{
		RemoveEntity(glow);
	}
	s_Ground[i].glow = INVALID_ENT_REFERENCE;
	int name = EntRefToEntIndex(s_Ground[i].name);
	if (name > MaxClients)
	{
		RemoveEntity(name);
	}
	s_Ground[i].name = INVALID_ENT_REFERENCE;
}

public Action TitanGround_OnTransmit(int glow, int client)
{
	TitanGround_AskHook(glow);
	if (client < 1 || client > MaxClients)
	{
		return Plugin_Handled;
	}
	int ref = EntIndexToEntRef(glow);
	for (int i = 0; i < TITAN_GROUND_MAX; i++)
	{
		if (s_Ground[i].glow == ref)
		{
			return s_Ground[i].sees[client] ? Plugin_Continue : Plugin_Handled;
		}
	}
	return Plugin_Handled;
}

public Action TitanGround_OnNameTransmit(int name, int client)
{
	TitanGround_AskHook(name);
	int ref = EntIndexToEntRef(name);
	for (int i = 0; i < TITAN_GROUND_MAX && client >= 1 && client <= MaxClients; i++)
	{
		if (s_Ground[i].name == ref)
		{
			return s_Ground[i].reads[client] ? Plugin_Continue : Plugin_Handled;
		}
	}
	return Plugin_Handled;
}

/** Without the always-transmit flag the game asks the hook for each client. */
static void TitanGround_AskHook(int entity)
{
	int flags = GetEdictFlags(entity);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(entity, flags ^ FL_EDICT_ALWAYS);
	}
}

/** The label over the weapon with the distance, for this player only. In reach it stays and names their pickup key. */
static void TitanGround_Label(int i, int client)
{
	int prop = EntRefToEntIndex(s_Ground[i].prop);
	float left = s_Ground[i].expires - GetGameTime();
	if (prop <= MaxClients || left <= 0.0)
	{
		return;
	}
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	float pos[3];
	GetEntPropVector(prop, Prop_Send, "m_vecOrigin", pos);
	event.SetFloat("worldPosX", pos[0]);
	event.SetFloat("worldPosY", pos[1]);
	event.SetFloat("worldPosZ", pos[2] + s_Ground[i].mark);
	event.SetInt("id", s_Ground[i].id);
	// Nothing to follow: with an entity here the client puts the marker on top of it, so on the name.
	event.SetInt("follow_entindex", 0);
	bool near = s_Ground[i].near[client];
	event.SetFloat("lifetime", near || left < s_Ground[i].label ? left : s_Ground[i].label);
	event.SetInt("visibilityBitfield", 1 << (client & 31));
	event.SetBool("show_distance", true);
	char text[160];
	strcopy(text, sizeof(text), s_Ground[i].text);
	if (near)
	{
		// The client puts the player's own key (H by default) in place of the command.
		Format(text, sizeof(text), "Press %%use_action_slot_item%% to pick up: %s", s_Ground[i].text);
	}
	event.SetString("text", text);
	event.SetString("play_sound", "misc/null.wav");
	event.FireToClient(client);
	event.Cancel();
}

static void TitanGround_Unlabel(int i, int client)
{
	Event event = CreateEvent("hide_annotation", true);
	if (event != null)
	{
		event.SetInt("id", s_Ground[i].id);
		event.FireToClient(client);
		event.Cancel();
	}
}
