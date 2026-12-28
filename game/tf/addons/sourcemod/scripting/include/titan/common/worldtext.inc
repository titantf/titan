// Floating text over an entity with TF2's point_worldtext (#945): the worn title
// above a player's head (titan-hud/overhead.sp) and the legend name over a
// Return of the Legends robot (titan-legends/spawn.sp); and the Christmas words
// in the sky (titan-seasonal/christmas.sp). A plain map entity
// the game draws by itself: nothing runs on the client, so nothing for
// anti-cheat to flag.
#if defined _titan_common_worldtext_included
 #endinput
#endif
#define _titan_common_worldtext_included

#include <sdktools>
#include <titan/common/entity>

#define TITAN_WORLDTEXT_FONT_BUILD   0  // "TF2 Build" with its outline
#define TITAN_WORLDTEXT_FACE_PLAYER  1  // always turned to the viewer

/**
 * A point_worldtext showing `message` at `pos` in the world. `color` is r, g,
 * b, a; `spacingX` is the game's textspacingX, added to every character's
 * advance (font units; shimmer-letters.inc places one letter of a word with
 * it). Returns the entity, or 0 when the edict room is short
 * (Titan_CanSpawnEntity) or the engine refused it. The caller removes it.
 * `roomKnown`: the caller made sure of the room for all its texts at once. Each
 * check counts every entity of the server, too much for one a letter (#4292).
 */
stock int Titan_CreateWorldTextAt(const float pos[3], const char[] message, float size, const int color[4],
	int font = TITAN_WORLDTEXT_FONT_BUILD, int orientation = TITAN_WORLDTEXT_FACE_PLAYER, float spacingX = 0.0,
	bool roomKnown = false)
{
	if (!roomKnown && !Titan_CanSpawnEntity())
	{
		return 0;
	}
	int text = CreateEntityByName("point_worldtext");
	if (text <= MaxClients)
	{
		return 0;
	}
	char value[32];
	DispatchKeyValue(text, "message", message);
	FormatEx(value, sizeof(value), "%.1f", size);
	DispatchKeyValue(text, "textsize", value);
	IntToString(font, value, sizeof(value));
	DispatchKeyValue(text, "font", value);
	IntToString(orientation, value, sizeof(value));
	DispatchKeyValue(text, "orientation", value);
	DispatchKeyValue(text, "rainbow", "0");
	if (spacingX != 0.0)
	{
		FormatEx(value, sizeof(value), "%.4f", spacingX);
		DispatchKeyValue(text, "textspacingX", value);
	}
	FormatEx(value, sizeof(value), "%d %d %d %d", color[0], color[1], color[2], color[3]);
	DispatchKeyValue(text, "color", value);
	DispatchSpawn(text);
	TeleportEntity(text, pos, NULL_VECTOR, NULL_VECTOR);
	return text;
}

/**
 * Titan_CreateWorldTextAt, `height` units above `parent`'s origin and parented
 * to it, so it moves with it and goes with it.
 */
stock int Titan_CreateWorldText(int parent, const char[] message, float height, float size, const int color[4],
	int font = TITAN_WORLDTEXT_FONT_BUILD, int orientation = TITAN_WORLDTEXT_FACE_PLAYER, float spacingX = 0.0,
	bool roomKnown = false)
{
	float pos[3];
	GetEntPropVector(parent, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += height;
	int text = Titan_CreateWorldTextAt(pos, message, size, color, font, orientation, spacingX, roomKnown);
	if (text != 0)
	{
		Titan_SetParent(parent, text);
	}
	return text;
}

/** New text on a point_worldtext from Titan_CreateWorldText. */
stock void Titan_SetWorldTextMessage(int text, const char[] message)
{
	SetVariantString(message);
	AcceptEntityInput(text, "SetText");
}

/**
 * New size and height on a parented point_worldtext from Titan_CreateWorldText
 * (the player it belongs to changed size, #1445). The spacing of a text split
 * into letters is in font units, so it stays right.
 */
stock void Titan_SetWorldTextLayout(int text, float height, float size)
{
	float pos[3];
	pos[2] = height; // a parented entity is moved in its parent's space
	TeleportEntity(text, pos, NULL_VECTOR, NULL_VECTOR);
	SetVariantFloat(size);
	AcceptEntityInput(text, "SetTextSize");
}

/** New r, g, b, a on a point_worldtext from Titan_CreateWorldText (a lower alpha dims it). */
stock void Titan_SetWorldTextColor(int text, const int color[4])
{
	SetVariantColor(color);
	AcceptEntityInput(text, "SetColor");
}
