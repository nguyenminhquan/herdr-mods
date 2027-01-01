# Scratchpad

A small place to write a message before an agent gets it. In a terminal, Enter sends; here Enter is a new line, so a long prompt can be drafted, edited and then sent in one go. It opens as a window over the layout, or as a tab.

![Scratchpad](preview.png)

## What you see

A 600 x 340 window, 12px padding and 10px between rows, on the theme's `popover` color. Top to bottom:

1. **Header:** "Scratchpad" (13px, semibold) on the left. On the right, 11px in `dim`: `⌘↩ send · Esc close` in a window, `⌘↩ send` in a tab. On Linux and Windows it says `Ctrl+Enter` instead of `⌘↩`.
2. **Text box:** fills the remaining height. `background` fill, 8px radius and padding, 1px border in `input` that turns `accent` while typing. Text is 13px in the person's terminal font. The placeholder is "Write your message…".
3. **Agent chips, in a tab only:** one per agent, wrapping, 26px high, at most 260px wide, labeled `space › agent`. The chosen one has an `accent` border.
4. **Footer:** a status line (11.5px, `muted`, or `blocked` for errors), then Clear, Copy and Send. Buttons are 28px high with a 7px radius. Send uses `solid`; the others use `raised`. Unavailable buttons are at 45% opacity.

## How it behaves

- **Keys while typing:** Enter and Shift+Enter add a new line, Cmd+Enter sends (Ctrl+Enter on Linux and Windows), and Esc closes the window. Esc does nothing visible in a tab.
- **Who gets it:** a window sends to the agent in the focused pane, and the status line reads `To <agent>` or "No agent in the focused pane". A tab sends to the chosen chip.
- **Agents only:** it never sends to a plain shell, where the text would run as a command.
- **After sending:** the draft clears. A window closes; a tab stays open and says `Sent to <agent>.` If the text was edited during the send, the new text is kept. If the send fails, the draft stays and the error shows in the status line.
- **Drafts:** saved 400ms after the last edit and on close, until sent or cleared. The window has one draft; each tab has its own.
- **Focus:** the text box takes the keyboard when it opens, but a reload doesn't take it from another pane.
- **Agent status:** working, blocked, done and idle agents all look the same here and can all be sent to.

## Built from

- `mods/scratchpad/main.js`: one `View`, with `Textarea` from `gpui-base`.
- `mods/scratchpad/mod.json`: `"place": "none"`, `"focusable": true`, a `window` overlay and a palette entry called Scratchpad.
- `keys.json`: Cmd+Shift+M on macOS, or Ctrl+Shift+M on Linux and Windows, runs `mod.open:scratchpad`. Only the one for the person's system is needed.
- As a tab: `tab.new` with `mod: "scratchpad"` and `props: {"draft": "<unique id>", "to": "<agent address>"}`. Both props are optional; tabs without `draft` share the window's draft.
- From `herdr`: `agents`, `focused`, `panes`, `shared`, `setShared`, `nextCommand`, `closeOverlay`, `settings`, `theme`, `window`, `props` and `hc`.
- Shared state: `scratchpad.draft`, and `scratchpad.draft.<id>` for tabs.
- The only program it runs is `hc send <agent> -- <text>`. It doesn't use the network.

## Watch out

- `hc send` presses Enter after the text. That is why the target must come from `agents()`.
- Compare targets by `address`, not by terminal id, so agents on other machines match too.
- Bind the keys in the context `Scratchpad > Input`. A plain `Scratchpad` context loses to the text box and to global shortcuts such as Shift+Enter.
- Herdr drops the keys a mod bound whenever `keys.json` is saved. `bound-keys.js` binds them each time the mod starts and again when that file changes. Don't guard the binding with a flag: the keys would never come back.
- A window and a tab can be open together. Only the one being typed in may act on a command.
- Herdr focuses a new tab's pane shortly after `init`, so the text box asks for focus again after 150ms and 600ms.
- Drafts are stored as plain text in Herdr's `shared.json`.
- In key names, `cmd` means the Super key on Linux, not Ctrl. Pick the send key from `window()?.platform`, which is null during `herdr-app check`.
- Used on macOS. The Linux and Windows keys haven't been tried on those systems yet.

## Done when

- `node --test tests/*` passes, and `herdr-app check` passes on the mod folder.
- Esc still closes the window, and Cmd+Enter still sends, after `keys.json` was saved.
- Cmd+Shift+M (Ctrl+Shift+M on Linux and Windows) opens the window with the text box focused, and pressing it again closes it.
- Enter adds a line, and Cmd+Enter (or Ctrl+Enter) sends the whole text to the agent in the focused pane and closes the window.
- With a plain shell focused, Send is unavailable and nothing is sent.
- Text typed before closing is still there on reopening.
- Two tabs opened with different `draft` props keep separate text.
