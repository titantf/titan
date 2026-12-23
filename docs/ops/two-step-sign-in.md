# Staff two-step sign-in

Every staff account (moderator, admin, owner) needs an authenticator app or a
passkey on top of the Steam sign-in (#484). The API server decides: until a
session has passed the second step, it counts as a player's session on every
route. Players are not asked.

- **Nobody is locked out.** Staff without a second step get the setup page
  (`/two-step`) when they open any staff page. They set it up there, save the
  recovery codes and go on to the page they wanted. There is no deadline, and
  nobody has to allow it.
- With a second step set up, the same page asks for it once per sign-in.
- Staff buttons outside the staff pages, like Lock on a forum thread, stay
  visible. Pressing one opens the setup or the check, then the action runs.
- The rest of the site works as before.
- What staff set up is at `/settings/security`.
- Critical actions ask again, then stay quiet for 30 minutes on that session.
  Role changes and two-step resets ask every time. The list is
  `apps/server/src/lib/critical-actions.ts`; a new staff route counts as
  critical until it is listed as routine.
- It covers the website, the launcher and the API. The launcher opens the page
  in the browser and goes on after it. Rights inside the game follow the Steam
  account itself. If somebody's Steam account is taken over, remove their role
  on the Team page first: that takes their game rights away too.
- Automated jobs use their own keys (`JOBS_SECRET`, game server tokens, the
  trade bot's signature) and are never asked.

## The first setup

1. A Steam sign-in from the last 10 minutes. The page has the button for it.
2. When the account has a confirmed email, the one-time code sent there. It
   works for 15 minutes, only in the browser that asked for it. Accounts
   without a confirmed email, and a site without email, skip this step.
3. An authenticator app or a passkey, then ten recovery codes.

The person gets a message, the other owners get one too, and it is in the
staff log. Adding or removing a method later needs one that is set up already.

## Lost phone

1. Use one of the ten recovery codes in the "Confirm it's you" window, then
   add a new method and make new codes.
2. No codes left: an owner opens the Team page and resets the person's
   two-step sign-in with a reason, after checking that it is really them. The
   person is signed out everywhere and sets it up again on the next staff page
   they open.
3. An owner lost everything: use the server step below. The site cannot reset
   an owner, so one stolen owner session cannot lock out another owner. That
   stays so for 7 days after somebody stops being an owner.

## The server step (works for the only owner)

Run it in a container of its own, made from the API service: it gets the same
settings and its own memory. Never use `docker exec` in the running API
container: a second program there can push it over its memory limit, and the
site goes down. Run it in the folder of the server's `docker-compose.yml`.
Without `--write` it only says what it would do.

```sh
two_step() { docker compose run --rm --no-deps -T api bun dist/two-step.mjs "$@"; }
two_step
two_step --reset <SteamID64> --reason "lost phone"
two_step --reset <SteamID64> --reason "lost phone" --write
```

After the reset, sign in with Steam and open any staff page. For 24 hours the
setup does not ask for the code by email, in case the inbox is lost too. The
reset is written to the staff log.

If the second step itself is broken, switch the rule off for everyone. What
people set up stays, and the servers follow within 30 seconds.

```sh
two_step --off --write
```

## Changing `BETTER_AUTH_SECRET`

Authenticator keys and recovery codes are stored encrypted with a key made
from `BETTER_AUTH_SECRET`. After a new secret they stop working; passkeys
keep working. Before you change it, make sure every owner has a passkey. If
nobody can confirm any more, use the server step above: switch the rule off,
reset the accounts that need it, switch it on again.

## Switching the rule on

```sh
two_step --on
two_step --on --write
```

It works at once, and staff without a second step get a message. Nobody has to
prepare anything: they set it up the next time they open a staff page. The
status also counts owner roles that end on a date: the only owner's must not.
