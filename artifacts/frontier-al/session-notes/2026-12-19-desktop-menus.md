# 2026-12-19 — desktop menus and Help popup

- Side-panel tabs: 4-column grid, one shared list in `lib/railTabs.ts`.
- Help button: now opens `HelpDialog` (globe controls, tab list, gameplay guide link).
- Mission banner: z-index 60 to 45, so popups cover it.
- Academy grid fits the panel width; activity-log button moved left of the panel.
- `lib/fetchEconomics.ts`: non-OK responses now throw instead of being read as data.
- Open: Armory loads slowly; other screen sizes unchecked. Next unit: globe visuals.
