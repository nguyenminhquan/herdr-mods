// Which extra panel each space had open. Herdr's tab bar remembers Files and Changes
// and closes anything else when the space changes; this opens ours again after it.
// No Herdr imports, so plain Node can test it.

// Long enough for the tab bar's own commands to land first.
export const SETTLE = 150;

export class PanelMemory {
  constructor(saved = {}) {
    this.saved = saved;
    this.space = undefined;
    this.want = null;
    this.until = 0;
  }

  // Call with what shows now. Returns { show } to open a panel, { wait } to be called
  // again after that many ms, and { changed } when `saved` should be stored.
  step({ space, now, extras, at }) {
    if (space === undefined || space === null) return {};
    if (space !== this.space) {
      const first = this.space === undefined;
      this.space = space;
      const saved = this.saved[space];
      // At the start the layout already shows what was open last.
      this.want = !first && extras.includes(saved) ? saved : null;
      if (!first) {
        this.until = at + SETTLE;
        return { wait: SETTLE };
      }
    }
    // What shows may still be the last space's panel: don't take it for this one's.
    if (at < this.until) return { wait: this.until - at };
    if (this.want) {
      const show = this.want;
      this.want = null;
      if (show !== now) {
        this.until = at + SETTLE;
        return { show, wait: SETTLE };
      }
    }
    return this.record(extras.includes(now) ? now : null);
  }

  // A click is this space's choice, whatever was still to come.
  choose(space, panel) {
    this.space = space;
    this.want = null;
    this.until = 0;
    return this.record(panel);
  }

  record(panel) {
    if ((this.saved[this.space] ?? null) === panel) return {};
    this.saved = { ...this.saved };
    if (panel) this.saved[this.space] = panel;
    else delete this.saved[this.space];
    return { changed: true };
  }
}
