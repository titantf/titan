// The titan.tf chat tag (titantf/titan#664): "titan.tf | " starts the lines that had a tag in the old
// plugins, command answers and errors, not rewards, drops and game events. Titan's old colours (titangrey
// tag, titanwhite text). No natives: game/server/plugins use it too.
// titan-chattag puts it in place of "[SM] " and the old "[Titan] " tags on lines from other plugins.
#if defined _titan_common_tag_included
 #endinput
#endif
#define _titan_common_tag_included

#include <titan/common/convar> // every plugin with a tag makes its settings with it (#4048)

/** The tag without colours, for ReplyToCommand: a console shows it as it is, titan-chattag colours it in chat. */
#define TITAN_TAG_PLAIN "titan.tf | "

/** titangrey and titanwhite, the old titan chat colours ("\x07RRGGBB"). */
#define TITAN_TAG_COLOR      "\x07C8CBC2"
#define TITAN_TAG_TEXT_COLOR "\x07FFFFFF"

/** The tag with its colours, for PrintToChat; the text after it is titanwhite. */
#define TITAN_TAG "\x01" ... TITAN_TAG_COLOR ... TITAN_TAG_PLAIN ... TITAN_TAG_TEXT_COLOR

/** For PrintToChat(All) lines with plain player names (%N, GetClientName), in plugins without titan/chat.inc:
 *  titan-chattag puts TITAN_TAG in its place and each player's name loadout in the line (#1729). */
#define TITAN_TAG_NAMES "[titan:names] "

/** The tag of the Legends event (#1717), the same pair: for ReplyToCommand, and for PrintToChat in the same colours. */
#define TITAN_LEGENDS_TAG_PLAIN "Legends | "
#define TITAN_LEGENDS_TAG "\x01" ... TITAN_TAG_COLOR ... TITAN_LEGENDS_TAG_PLAIN ... TITAN_TAG_TEXT_COLOR
