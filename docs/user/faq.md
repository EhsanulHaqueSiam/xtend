# FAQ

**Will this get my account suspended?**
Browsing through the session view is your own browser session doing what a browser does;
nothing is replayed, and Clean X is CSS only. The only writes through your session are ones
you click yourself, a reply from Engage or a post with media, one at a time at a human pace,
which is no different from using X. Turn **Act through X for what I click** off in Settings
and replies go through the API instead. Everything else that writes goes through X's official
API, declared and billed. Automations never touch the session.

**Why does a button show a price?**
Because that click pays X or a model through treg. The number is what you will be charged. A
button that says free is served from the cache, from what the session already saw, through your
own session, or by your own model.

**What does the pool get from me?**
While pool sharing is on (the default), the public posts you scroll past, their authors and the
numbers you saw, with a random install id, for Library's Trends. Never your handle, DMs,
bookmarks or which account saw what. Settings, Pool lists exactly what leaves and turns it off.

**Where is my treg token stored?**
Encrypted in the service's database with a key in `~/.xtend`. A copied database does not leak
it.

**Does Xtend read my DMs?**
Chat shows your chats as X's own page draws them in your session, and what you write goes into
X's own composer there. They stay in the app's memory: never sent to the service, stored or
logged. Engage's DMs lists the same chats while X's Chat is open beside it, and reads DM history
through the X connection only on your click.

**Is Grok Xtend's AI?**
No. Grok is X's, on your X account, and X's page under Xtend runs it; Xtend draws it and sends
only what you type, with X's own Send. Your questions and Grok's answers stay in the app's memory:
never sent to the service, stored or logged. Xtend's own assist is the priced buttons inside its
screens, on your own Claude or Codex login.

**Can I use the tools without the desktop app?**
Yes, from a browser against a running service (see [Remote service](./remote-service.md)).
You lose the x.com panel and the free observations the desktop captures.

**Nothing shows in Seen, Targets or Best time.**
They are built from what the session view observed. Browse X in the desktop app for a while.

**A queued post did not go out.**
The service must be running at the slot: the app open, or `xtend service install` done, or a
remote service. A post with media also needs the desktop app open, since it goes through your
session. Check Compose's Failed section for the reason, and Settings for the budget.

**How do I move Xtend to another machine?**
Copy `~/.xtend`. The X session is not in it; sign in again in the new app.
