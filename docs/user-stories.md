# OmniMap: user stories

OmniMap is the rebuild of Mindmap Studio: the same mind-mapping editor, now running on
your own server, with server-side storage, a faster canvas and a redesigned interface.

This file is the brainstorm and the build plan in one place. Each story is tagged:

- **Now**: built in this rebuild.
- **Next**: worth building soon; the code leaves room for it.
- **Later**: interesting, but it costs more than it returns today, or needs a decision first.

## Framing

**Who uses it.** One owner who self-hosts. They think in maps for planning, studying and work,
write in Vietnamese and English, use a desktop most of the time and a phone or tablet now and then.
Sometimes they want to show a map to someone else.

**The job.** *When I have a tangle of ideas, I want to get them out of my head and into a structure I
can rearrange fast, so I can see the shape of the problem and act on it, on whatever device I'm on.*

**What the old app got wrong for that job.**

1. Maps lived in one browser on one machine. On a server, that becomes "my maps are on my server
   and I can open them anywhere". This is the biggest change, and storage is designed around it.
2. Panning re-rendered every topic on every pointer move, so big maps stuttered. The canvas has to
   stay smooth at 2,000+ topics.
3. A 475 KB bundle loaded the PDF writer and the server renderer before the first paint.
4. A wall of toolbar buttons. Most edits happen on one selected topic, so the controls belong next
   to it.

**Opinion on scope.** Real-time co-editing is the feature people expect from a server app. For one
owner across a few devices it's the wrong first bet: it means CRDTs, websockets and presence for a
problem that conflict detection solves in 1% of the code. Detect conflicts now, add co-editing only
if more than one person edits the same map.

---

## A. Server, access and data safety

**A1. Run it with one command.** *Now*
As the owner, I want to start OmniMap with `docker compose up -d` (or `npm start` without Docker),
so I don't have to babysit a build on my server.
- One container, Node 22 Alpine, no runtime npm dependencies on the server side.
- Port, host and data folder are set by environment variables; maps live in a mounted volume.
- `/api/health` answers for the container healthcheck; SIGTERM finishes in-flight writes, then exits.

**A2. Keep strangers out.** *Now*
As the owner, I want a password in front of my maps, so a public server doesn't publish my thinking.
- `OMNIMAP_PASSWORD` turns on a sign-in screen; without it the server logs a warning on start.
- Session cookie is HttpOnly, SameSite=Lax, signed, 30 days; Secure behind HTTPS.
- Five wrong attempts from one address in ten minutes locks that address out for ten minutes.
- Sign-in screen: one field, the password manager fills it, Enter submits, the error sits under the
  field and says what to do ("Wrong password. Try again, or check OMNIMAP_PASSWORD on the server.").

**A3. Never lose a map to a bad write.** *Now*
As the owner, I want every save to be atomic, so a crash or a full disk never leaves half a file.
- Write to a temp file, fsync, rename. Writes to one map are queued, never interleaved.

**A4. Undo a delete.** *Now*
As the owner, I want deleted maps to go to a trash, so a mis-click costs nothing.
- Delete shows a toast with **Undo** for 6 seconds; the file moves to `trash/` on the server.
- *Next:* a Trash view in the library with Restore and Empty trash.

**A5. Go back to an earlier version.** *Now*
As the owner, I want the server to keep earlier versions of a map, so I can recover from a bad
restructure days later.
- The server snapshots the previous version when the last snapshot is over 10 minutes old, and keeps 30.
- A Version history dialog previews each version; **Restore this version** is an ordinary edit, so Undo takes it back.

**A6. Back up in one step.** *Now*
As the owner, I want my data folder to be plain JSON files, so `tar` or any backup tool works and I
can read my maps without OmniMap.

**A7. Bring my old maps over.** *Now*
As the owner, I want to import the `.json` files Mindmap Studio saved, one at a time or many at
once, so the rebuild doesn't strand my work.
- Drag files onto the library, or use **Import**; old schema versions are migrated on load.
- A command-line importer for a whole folder: `node server/import.mjs ~/maps/*.json`.

---

## B. Library: find, start and organise maps

**B1. See all my maps at a glance.** *Now*
As the owner, I want a library of my maps with a picture of each, so I recognise a map by its shape
before I read its title.
- Each card: a live silhouette of the map in its theme colours, the title, topic count, "edited 3h ago".
- Cards lift 2px on hover; the silhouette zooms slightly inside its frame. Keyboard: Tab to a card,
  Enter opens it.
- Sorted by last edit. An empty library shows one clear action: **New map**.

**B2. Find a map by typing.** *Now*
As the owner, I want to filter the library by title as I type, so I reach a map in two keystrokes.
- `/` focuses the filter. The count updates live ("4 of 37 maps").

**B3. Start from a shape, not a blank page.** *Now*
As the owner, I want to start a map from a layout template (mind map, logic chart, org chart,
timeline, fishbone), so the structure I need is there from the first keystroke.
- **New map** opens straight into the editor with the central topic in edit mode.
- A menu beside it offers the five templates, each with its own small diagram.

**B4. Rename, duplicate and delete from the library.** *Now*
As the owner, I want a menu on each card for these, so I don't open a map just to tidy up.

**B5. Open a map by link.** *Now*
As the owner, I want every map to have its own URL (`/m/<id>`), so a bookmark or a link from my
phone opens it directly.

**B6. Folders or tags.** *Later*
Worth it once the library passes ~50 maps. Pinning a map to the top is a cheaper first step (*Next*).

---

## C. Editing speed

**C1. Build a map without touching the mouse.** *Now*
As a keyboard user, I want Tab for a child, Enter for a sibling, arrows to move, typing to edit and
Alt+arrows to restructure, so a map grows as fast as I think.
- Everything from Mindmap Studio stays; the shortcuts are listed in a `?` sheet.

**C2. Act on a topic where it is.** *Now*
As a mouse or touch user, I want a small toolbar to float above the selected topic, so the common
actions sit where I'm looking, not in a toolbar at the top of the screen.
- Add child, add sibling, colour, icon, note, collapse, more. It follows the topic while panning,
  flips below when there's no room above, and hides while dragging or editing.

**C3. Find any command.** *Now*
As the owner, I want a command palette (Ctrl+K), so I never hunt through menus and I learn the
shortcuts as I go.
- Lists actions with their shortcut, filters as I type, Enter runs. Also jumps to topics by text.

**C4. Paste a list, get a branch.** *Now*
As the owner, I want to paste an indented list or Markdown outline onto a selected topic and get
real child topics, so notes from elsewhere become structure in one move.

**C5. Drag to restructure.** *Now*
As the owner, I want to drag a topic onto another to re-parent it, or onto its top or bottom edge to
reorder, with a clear drop indicator, so restructuring feels physical.

**C6. Multi-select and style together.** *Now*
Marquee, Shift-click and Ctrl-click select several topics; the Format panel styles them all at once.

**C7. Relationship lines and summaries.** *Next*
As the owner, I want to draw a curved arrow between any two topics and a bracket that summarises
siblings, as GitMind does, so cross-links show without breaking the tree.

---

## D. Look and structure

**D1. Five layouts, one click.** *Now*
Mind map, logic chart, org chart, timeline, fishbone. Switching reframes the view.

**D2. Themes that look made, not default.** *Now*
As the owner, I want a handful of themes with real character (Ink, Blueprint, Clay, Forest,
Midnight, Paper), so a map looks finished without styling it by hand.
- Each level-1 branch takes its own colour and descendants inherit tints. Hand-set styles survive
  a theme change; **Reset to theme** clears them.

**D3. Light and dark interface.** *Now*
The app follows the system setting and remembers a manual choice. The map theme is chosen per map;
a map created while the interface is dark starts in Midnight.

**D4. Per-map font.** *Later*
A choice of a serif or mono face for the map. Needs the export to embed each face, so it waits.

---

## E. Topic detail

**E1. Notes, links and icons.** *Now*
Kept from Mindmap Studio: a note per topic (optionally shown under it), a link, and emoji icons,
all shown as badges and preserved in every export.

**E2. Canvas notes.** *Now*
Double-click empty canvas to drop a sticky note anywhere; drag it to move it.

**E3. Task checkboxes and progress.** *Later*
Tick a topic done and see a branch's progress. Good for plans, but it changes the data model.

**E4. Images in topics.** *Later*
Needs upload storage and image handling in exports.

---

## F. Big maps

**F1. Stay smooth at 2,000 topics.** *Now*
As the owner, I want panning and zooming to stay at 60 fps on a big map, so the tool keeps up.
- Measured on 2,220 topics with the CPU slowed 4×: a pan frame went from 98.5 ms to 17.8 ms.
- Pan and zoom move one SVG transform outside React.
- Only topics whose box changed re-render after an edit.
- Above ~300 topics, only topics near the viewport are drawn.

**F2. Know where I am.** *Now*
As the owner, I want a minimap in the corner showing the whole map and my viewport, so I never get
lost in a big map. Click or drag in it to jump. It hides on small screens.

**F3. Search inside a map.** *Now*
Ctrl+F rings every match and dims the rest; Enter steps through them and pans to each.

**F4. An outline beside the map.** *Now*
The outline edits the same document as the canvas, and only renders the rows on screen, so a
2,000-row outline scrolls smoothly.

**F5. Focus on one branch.** *Next*
Show one branch as if it were the whole map, with a breadcrumb back to the root.

---

## G. Saving and conflicts

**G1. Saving I never think about.** *Now*
As the owner, I want every change saved to the server automatically, with a quiet status in the top
bar ("Saved", "Saving…", "Offline, saved on this device"), so I trust it and forget it.

**G2. Don't lose work when the network drops.** *Now*
As the owner, I want unsaved changes kept in the browser and sent when the server comes back, so a
train tunnel doesn't cost me a paragraph.

**G3. Two tabs, one map.** *Now*
As the owner, I want changes made in another tab, on another device or by Claude to reach the
tab I have open, and to be merged with what I am typing, so one never silently overwrites another.
- Every save is announced live; a clean tab takes the new version in, a tab with unsaved changes
  merges three ways and saves the result. **Load theirs / Keep mine** remains for the rare case a
  merge cannot run.

**G4. Live co-editing.** *Later*
See the opinion on scope above.

---

## H. Sharing and export

**H1. Export the formats I use.** *Now*
PDF (page size, margins and quality, with the resulting size shown first), PNG, SVG, Markdown,
OPML and JSON. Exports use the same renderer as the screen and embed the map font, so they match.

**H2. Share a read-only link.** *Next*
As the owner, I want a link that shows one map read-only without the password, so I can send a
plan to a colleague. Revocable from the map's share menu.

**H3. Embed a map in a page.** *Later*

---

## I. Phone and tablet

**I1. Read and lightly edit on a phone.** *Now*
As the owner, I want to open a map on my phone, pan with one finger, pinch to zoom, tap to select
and double-tap to edit, so I can check or fix a map away from my desk.
- Panels become sheets; the top bar keeps back, title and save status; tap targets are 44px.

---

## J. Accessibility and polish

**J1. Keyboard reaches everything.** *Now*
Every control is a real button with a name; focus shows a 2px ring in the accent colour; dialogs
trap focus and Escape closes them.

**J2. Calm motion.** *Now*
Buttons step 1px on hover and press on click, cards lift 2px, menus fade in 6px. Nothing moves
under `prefers-reduced-motion`.

**J3. Readable in Vietnamese.** *Now*
The map font covers Vietnamese, including stacked diacritics, on screen and in every export.

---

## K. Working with Claude

**K1. Claude edits my maps while I watch.** *Now*
As the owner, I want to ask Claude, in any Claude app, to build or rework a map on my server and see
the result appear in my open tab, so thinking with Claude ends in a map, not a wall of text.
- OmniMap is an MCP server at `/mcp`. Changes appear live, the changed topics ring for a moment,
  and the toast offers **Undo**.

**K2. Claude knows what I'm looking at.** *Now*
As the owner, I want to say "this topic" and have Claude know which one, so I don't copy ids around.
- Each tab reports its open map and selection; `get_user_context` hands both to Claude.

**K3. Connecting is one approval.** *Now*
As the owner, I want to add OmniMap as a connector and approve it with my OmniMap password, so
there's no token to copy into each app.
- OAuth 2.1 with PKCE and dynamic registration; a fixed token for Claude Code and private networks;
  a stdio bridge for Claude Desktop on a VPN.

**K4. I can see and undo what Claude did.** *Now*
Claude's edits are ordinary saves: in version history, undoable, and deleted maps go to the trash.

**K5. Claude suggests, I accept.** *Next*
A mode where Claude's changes arrive as a proposal (ghosted topics) that I accept or reject per
branch, for maps where I want the last word on every change.

**K6. Ask Claude from inside OmniMap.** *Later*
A prompt box in the editor that sends the selected branch to Claude. Needs an API key on the
server, which is a decision for you.

---

## Questions for you

1. **Is it just you, or will others sign in?** One password fits one owner. If a partner or a team
   will use it, user accounts move from *Later* to *Next*, and that changes conflict handling.
2. **Is it on the open internet, or behind a VPN or Tailscale?** That decides whether the read-only
   share link (H2) is worth its risk.
3. **Which phone tasks matter?** Reading and small fixes (I1) are cheap. Building whole maps on a
   phone needs its own input model.
