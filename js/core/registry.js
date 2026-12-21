// registry.js - how a feature module plugs into the screens without the screens knowing about it.
//
// A module registers one contribution per extension point when it loads; the screen that owns the point asks for everything
// registered with collect(). Three guarantees make features safe to add:
//   - a contribution that throws (or returns something malformed) is skipped and noted in `faults`; it can never blank a screen;
//   - the order is explicit (`order`, then `id`), so the screens look the same on every device and in every test;
//   - `enabled` can switch a contribution off (a kill switch for a feature that misbehaves).
// Registering the same id again replaces the earlier contribution, so loading a module twice never duplicates anything.

const str = (v) => typeof v === 'string' && v.trim() !== '';
const TONES = ['bad', 'warn', 'info', 'ok'];

/** Extension points. `check(item)` returns a problem as text, or '' when the item is fine. */
export const POINTS = {
  attention: {
    about: 'Today: items under "Needs your attention". Each item is { tone, icon, title, text, act, btn } and may carry id, f, tab or date for its button.',
    check: (i) => (!TONES.includes(i.tone) ? 'tone must be bad, warn, info or ok' : !str(i.icon) ? 'icon is missing' : !str(i.title) ? 'title is missing' : !str(i.text) ? 'text is missing' : !str(i.act) ? 'act (the action name) is missing' : !str(i.btn) ? 'btn (the button label) is missing' : ''),
  },
  commands: {
    about: 'Search and commands (Ctrl/Cmd+K). Each item is { label, icon, run } and may carry words (extra search terms).',
    check: (i) => (!str(i.label) ? 'label is missing' : !str(i.icon) ? 'icon is missing' : typeof i.run !== 'function' ? 'run must be a function' : i.words !== undefined && typeof i.words !== 'string' ? 'words must be text' : ''),
  },
};

/**
 * A registry of contributions. The app uses the shared one below; tests make their own.
 * options.log receives a message the first time a contribution misbehaves (default console.warn).
 */
export function createRegistry({ log = (m) => console.warn(m) } = {}) {
  const points = new Map(Object.keys(POINTS).map((p) => [p, new Map()]));
  const faults = [], told = new Set();
  const fault = (point, id, message) => {
    faults.push({ point, id, message, at: new Date().toISOString() }); if (faults.length > 25) faults.shift();
    const key = `${point}/${id}/${message}`; if (!told.has(key)) { told.add(key); try { log(`feature "${id}" (${point}): ${message}`); } catch { /* logging must never fail */ } }
  };
  const need = (point) => { const m = points.get(point); if (!m) throw new Error(`Unknown extension point "${point}". Known: ${[...points.keys()].join(', ')}.`); return m; };

  return {
    faults,
    /** Add a contribution: { id, provide(ctx) => items[], order = 100, enabled = () => true }. Returns a function that removes it again. */
    register(point, c) {
      const m = need(point);
      if (!c || !str(c.id)) throw new Error(`A contribution to "${point}" needs an id.`);
      if (typeof c.provide !== 'function') throw new Error(`"${c.id}" must give provide(ctx) that returns a list of ${point} items.`);
      if (c.order !== undefined && !Number.isFinite(c.order)) throw new Error(`"${c.id}": order must be a number.`);
      if (c.enabled !== undefined && typeof c.enabled !== 'function') throw new Error(`"${c.id}": enabled must be a function.`);
      m.set(c.id, { id: c.id, provide: c.provide, order: c.order ?? 100, enabled: c.enabled || (() => true) });
      return () => { m.delete(c.id); };
    },
    unregister(point, id) { return need(point).delete(id); },
    has(point, id) { return need(point).has(id); },
    /** The contributions of a point, in the order they are shown. */
    list(point) { return [...need(point).values()].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)); },
    /** Everything the enabled contributions provide right now, in order. Each item is a copy tagged with `from` (the contribution's id). */
    collect(point, ctx = {}) {
      const out = [], check = POINTS[point].check;
      for (const c of this.list(point)) {
        let on = true; try { on = !!c.enabled(); } catch (e) { fault(point, c.id, `enabled() failed: ${(e && e.message) || e}`); on = false; }
        if (!on) continue;
        let items; try { items = c.provide(ctx); } catch (e) { fault(point, c.id, `failed: ${(e && e.message) || e}`); continue; }
        if (items == null) continue;
        if (!Array.isArray(items)) { fault(point, c.id, 'provide() must return a list'); continue; }
        items.forEach((item, i) => {
          const bad = item && typeof item === 'object' ? check(item) : 'not an object';
          if (bad) fault(point, c.id, `item ${i + 1} dropped: ${bad}`); else out.push({ ...item, from: c.id });
        });
      }
      return out;
    },
  };
}

/** The registry the app uses. Feature modules call registry.register(...) when they load. */
export const registry = createRegistry();
