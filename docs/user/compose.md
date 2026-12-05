# Compose

Compose is drafts first. The section open in the sidebar picks which drafts you see; a card,
a row or **New draft** opens the composer. Press `c` anywhere in the app to open Compose.

## Sections

| section | what is there                                                                                                                                                                                                                                                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drafts  | the board of every draft, or as a list what you wrote and what Library's morning run and Automate wrote for you, each with its source. Library writes from your For you topics, with your best posts as the example of your taste. Queued and failed posts are in [Plan](./plan.md)'s Queue |
| Posted  | what went out from Xtend, with the link on X                                                                                                                                                                                                                                                |

In a list each row shows the first line, how many posts the thread has, its price to post and
its time.

## The drafts board

Drafts opens as four columns: Automatic, Drafts, Queued, Posted. Each card shows its first
line, how many posts, its time and its price. **Board** and **List** in the header switch
between the board and the list, and the choice is kept.

Drag a card to the right to move it on: an automatic draft becomes yours, and a draft dropped
on Queued takes the next free slot. Drag a queued card back to Drafts to unschedule it, or a
draft back to Automatic. A queued draft goes back to Drafts before it can go further. Each move
is one toast with Undo. Failed drafts sit in Drafts, marked failed. Posted cards do not move.

## The thread

A draft is one or more posts on a rail, each with its own `n/280` count in mono: amber in the
last 20 characters, red past the limit. With X Premium the limit is 25,000, X's longer posts,
once the desktop app has seen X's composer offer them; queued and scheduled posts use it too. The post you are writing shows its tools: media, who
can reply, move up or down, remove, add below.

- Paste plain text with blank lines between paragraphs and each paragraph becomes a post.
- Up to four images or a video per post. Drag to reorder. Each image's alt text goes into X's
  own image description when your session posts it.
- **GIF** on the first post picks from X's own GIF search when session actions are on in the
  desktop app. A GIF posts only on **Post now**, through your session, free: Queue and Schedule
  are off while one is picked, and a draft does not keep it.
- A link to an x.com post as its own line becomes a quote. The quoted post shows as a card
  when the Library has it; otherwise the bare link, which is what X will get. The quote rides
  on the first post and counts against its limit.
- **Options** holds the rest: a poll on the first post, who can reply to every post, seconds
  between thread posts.
- **Choose audience** posts the thread's first post to one of your Communities, through your
  session, on **Post now**. Queue and Schedule are off while one is picked: only your click can
  post to a Community.
- **Bold** and **Italic** (⌘B, ⌘I) format the selection when your X account has Premium and
  session actions are on. Like media, a formatted post goes only through your session, on your
  click: queued, it waits for **Post now**.

The preview beside the editor shows the thread as X will render it, with your avatar and name.

## Sending

Every send carries its price. The rate is per post, and a post with a link costs more than one
without.

- **Post now** shows the total, with the posts that carry a link or media counted apart, and
  sends the thread once you **Confirm and post**.
- **Queue** puts it on the next free slot from [Plan](./plan.md). The button beside it shows
  that slot; open it to pick a time of your own and **Schedule**.
- On the desktop with session actions on, **Post now** goes through your x.com session and is not
  billed: X's own composer sets the poll, media and who can reply. Queued and scheduled posts go
  through the API on their own, and the API uploads their media at its own price: $0.015 an
  image, plus $0.005 for its alt text, and up to $0.095 a video. Queue and Schedule show the
  total before you press them (see [x.com inside Xtend](./x-view.md)).

A thread posts one post at a time. If a later post fails, the draft lands in Plan's Queue as
failed, with what went out marked, and a retry continues from there.

## Replies and quotes

Reply with AI on a post in X opens Compose on a reply. The post you are
answering shows beside the editor, read from the Library when it is saved there, otherwise
from what the session view showed. Remix in the Library opens Compose with the post it was
inspired by beside it and linked on the draft. A post dropped on Compose in the sidebar starts
a draft that quotes it.

## Assist

At the foot of the writing column the model's help is one row of actions on the draft and a
topic box for thread ideas. Pick a tone first (Agree, Add a point, Ask, Contrarian, Sarcastic,
Warm, Short, or any); every action uses it and returns three options. Each action is one model call. Answers open
above the row, each with **Use** and **Dismiss**; nothing changes your draft until you click
Use.

- **Improve hook** offers new first lines.
- **Rewrite** reworks the current post.
- **Continue thread** writes the next posts after your last one.
- **Voice match** scores the draft against your posts the session saw, and reads X only when it
  saw fewer than five.
- **Ideas** writes thread outlines on the topic in the box; Use replaces the draft with one.

Beside the editor, the Context card shows the next free slot and your best hours, and posts you
already saw that are like your first line, all free; **Search X** looks further at its price.

Your voice notes and keywords from Settings go with every call. Model calls run on the model set
in Settings, Writing, and cost nothing through Xtend. See [Costs](./costs.md).
