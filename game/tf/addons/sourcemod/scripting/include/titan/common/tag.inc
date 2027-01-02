// The titan.tf chat tag (titantf/titan#664, #7027): "titan.tf | " starts the answer to a command or a menu, a refusal
// and an error, for the player who asked. A line to everybody, a game event, a reward, a hint and a line with a
// player's styled name have no tag: TITAN_PLAIN. Titan's old colours (titangrey tag, titanwhite text).
// No natives: game/server/plugins use it too. titan-chattag does the same for the lines of other plugins.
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

/** The start of a line without the tag, for PrintToChat(All): titanwhite text, as behind the tag. */
#define TITAN_PLAIN "\x01" ... TITAN_TAG_TEXT_COLOR

/** For PrintToChat(All) lines with plain player names (%N, GetClientName), in plugins without titan/chat.inc:
 *  titan-chattag takes it off, puts no tag in (#7027) and writes each player's name loadout in the line (#1729). */
#define TITAN_TAG_NAMES "[titan:names] "

/** In another plugin's chat line, right after its tag: a game event (#7011), also when it comes with a command. titan-chattag
 *  takes the tag off and puts none in, and the names get their loadout. Two colour codes with nothing between them: nobody sees them, also without
 *  titan-chattag. RTD (rtd/events.patch) and Attack on Teufort (aot/mark-events.sh) write the same bytes. */
#define TITAN_EVENT_MARK "\x06\x01"

/** The tag of the Legends event (#1717), the same pair: for ReplyToCommand, and for PrintToChat in the same colours. */
#define TITAN_LEGENDS_TAG_PLAIN "Legends | "
#define TITAN_LEGENDS_TAG "\x01" ... TITAN_TAG_COLOR ... TITAN_LEGENDS_TAG_PLAIN ... TITAN_TAG_TEXT_COLOR
