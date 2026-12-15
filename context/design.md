# context/design.md — HeaderVane UI/UX & 60-30-10 Design System

## Visual Direction
Architectural, precision-instrument developer UI (high-craft Swiss/editorial clarity, zero clutter, WCAG >= 4.5:1 contrast, Inter + JetBrains Mono, tabular-nums for scores).

---

## Locked 60-30-10 Palette — Obsidian & Neon Rose (Zero Semantic Conflict)

### Dark Mode (Default)
| Role | Color | Usage |
|------|-------|-------|
| **60% Base** | `#060709` | Page background |
| **30% Surface** | `#0F1117` | Card backgrounds, panels |
| **Elevated Surface** | `#171A23` | Modals, dropdowns, elevated cards |
| **Borders** | `rgba(255,255,255,0.08)` | Dividers, input borders |
| **10% Brand Accent** | **Neon Rose `#FF1E7A`** | Logo mark, hero headline word, primary CTA, active mode pill, "Copy for AI Agent" CTA |
| **Accent Solid (CTA bg)** | `#E01866` | 4.68:1 WCAG AA behind white text (buttons, active segment, skip link, ::selection) |
| **Text Primary** | `#F8F9FB` | Headlines, body text |
| **Text Secondary** | `#9CA3AF` | Muted labels, descriptions |

### Light Mode
| Role | Color | Usage |
|------|-------|-------|
| **60% Base** | `#F5F6FA` | Page background |
| **30% Surface** | `#FFFFFF` | Card backgrounds, panels |
| **Elevated Surface** | `#ECEEF5` | Modals, dropdowns, elevated cards |
| **Borders** | `rgba(15,23,42,0.09)` | Dividers, input borders |
| **10% Brand Accent** | **Deep Rose `#D91464`** | Logo mark, hero headline word, primary CTA, active mode pill, "Copy for AI Agent" CTA |
| **Accent Solid (CTA bg)** | `#D91464` | 4.96:1 WCAG AA behind white text (matches brand accent in light mode) |
| **Text Primary** | `#0D1017` | Headlines, body text |
| **Text Secondary** | `#4B5563` | Muted labels, descriptions |

### Semantic Status Colors (Strictly Separated from Brand Accent)

| Status | Color | Usage |
|--------|-------|-------|
| **Pass / `A+` / `A`** | **Emerald `#10B981`** | Good scores, passing checks |
| **Warning / `B` / `C` / WAF Hold** | **Amber `#F59E0B`** | Medium scores, WAF challenge detected |
| **Critical / Trap / `D` / `F`** | **Signal Crimson `#EF4444`** | Poor scores, trap warnings, critical issues |

---

## Surgical 10% Accent Placement
Use Neon Rose **ONLY** on:
- Brand logo mark
- Signature hero headline **one word**
- Primary Scan CTA button
- Active mode/tab pill (Dev / Recon toggle)
- Primary "Copy for AI Agent" CTA

**Never** flood cards or backgrounds with the brand accent.

---

## Responsive & Input UX
- **Mobile-first fluid layout** (360px to 1440px, zero horizontal scroll)
- `type="url"` input for mobile keyboard support
- Persistent Light/Dark theme toggle (top-right, accessible)
- Full keyboard navigation (tab order, focus states, ARIA labels)
- WCAG AA contrast ratios minimum (4.5:1 for text, 3:1 for UI elements)

---

## Typography
- **Primary Font:** Inter (UI, body, headings) — self-hosted via `@fontsource-variable/inter` (zero external CDN requests)
- **Monospace Font:** JetBrains Mono (scores, code snippets, headers, technical data) — self-hosted via `@fontsource-variable/jetbrains-mono` (zero external CDN requests)
- **Tabular Numbers:** Enabled for all scores and metrics (`font-variant-numeric: tabular-nums`)

---

## Component Patterns

### Score Display
- Large, prominent grade letter (A+/A/B/C/D/F)
- 100-point score in JetBrains Mono
- Color-coded by semantic status (not brand accent)

### Cards
- Surface background with subtle border
- Consistent 16px padding
- 8px border radius
- Hover: elevated surface + border opacity increase

### Buttons
- **Primary (Neon Rose):** Main CTAs (Scan, Copy for AI)
- **Secondary (Surface + Border):** Secondary actions
- **Ghost (Text only):** Tertiary actions, mode toggle pills
- All: 8px radius, 12px horizontal padding, 8px vertical, font-weight 500

### Inputs
- Surface background, border color
- Focus: Neon Rose border + subtle glow
- Error: Signal Crimson border
- URL input type for mobile keyboard optimization

### Toggle (Dev / Recon Mode)
- Pill-style segmented control
- Active: Neon Rose background, white text
- Inactive: Surface background, secondary text

---

## Animation & Motion
- **Respect `prefers-reduced-motion`**
- Subtle transitions (150-200ms) for hover/focus/active states
- No parallax, no auto-playing animations
- Score counter: optional count-up animation (respects reduced motion)

---

## Accessibility Checklist
- [ ] Semantic HTML structure
- [ ] ARIA labels on all interactive elements
- [ ] Focus indicators visible (Neon Rose outline)
- [ ] Color not sole conveyor of meaning (icons + text + color)
- [ ] Keyboard navigable (Tab, Enter, Space, Escape)
- [ ] Screen reader tested (NVDA/VoiceOver)
- [ ] WCAG 2.1 AA compliant