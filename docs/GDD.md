# PINOY BRAWL — Platform Strategy

**Status: CONFIRMED**

PINOY BRAWL will follow a **PC-first, mobile-later development strategy**.

### Phase 1 — Desktop Web

The initial release will target desktop browsers with keyboard and mouse controls.

All core gameplay systems, physics, character interactions, multiplayer features, and performance requirements will be validated on desktop first.

### Phase 2 — Mobile Web

After the desktop experience is stable, development will expand to Android and iOS browsers.

Mobile support will include:
- Touch-based movement and camera controls.
- Dedicated grabbing and combat buttons.
- Touch-and-hold charged throwing.
- Responsive menus and HUD.
- Mobile graphics and physics optimization.
- Device-specific performance testing.
- Cross-platform multiplayer compatibility testing.

### Architecture Requirement

Input handling, gameplay logic, physics simulation, and rendering must remain modular so that mobile controls can be added without rewriting the core combat systems.

### Scope Restriction

Do not implement mobile-specific controls or optimization during the initial Physics Playground milestone unless explicitly approved.

**Primary development target: PC. Future expansion: Mobile.**