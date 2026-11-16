---
name: awesome-design-md
description: >-
  Curated library of 84+ Stitch-format DESIGN.md design systems extracted from real websites
  (Claude, Linear, Vercel, Stripe, Apple, Cursor, Raycast, Notion, Airbnb, Spotify, etc.).
  Use this skill when the user wants to generate or copy a DESIGN.md file, apply a brand's
  visual identity/design system to a project or webpage, or browse/choose a design language
  for UI development.
---

# Awesome DESIGN.md Skill

This skill provides 84+ ready-to-use `DESIGN.md` design system specifications under [`./design-md/`](./design-md/). Each `DESIGN.md` follows the Google Stitch `DESIGN.md` format with 9 comprehensive sections:
1. **Visual Theme & Atmosphere** (Mood, density, design philosophy)
2. **Color Palette & Roles** (Semantic name + hex + functional role)
3. **Typography Rules** (Font families, hierarchy scale)
4. **Component Stylings** (Buttons, cards, inputs, navigation with states)
5. **Layout Principles** (Spacing scale, grid, whitespace philosophy)
6. **Depth & Elevation** (Shadow system, surface hierarchy)
7. **Do's and Don'ts** (Design guardrails and anti-patterns)
8. **Responsive Behavior** (Breakpoints, touch targets, collapsing strategy)
9. **Agent Prompt Guide** (Quick color reference, ready-to-use prompts)

## Workflow

1. **Select a Design System**:
   - If the user names a specific brand (e.g., "use Linear's design style", "copy Stripe's DESIGN.md"), locate its folder in the catalog below.
   - If the user describes a mood or industry (e.g., "dark developer-focused dashboard", "warm editorial layout"), recommend 2–3 matching entries from the catalog below and read the chosen `./design-md/<brand>/DESIGN.md`.
2. **Apply or Copy**:
   - **To apply to UI generation**: Read `/Users/guochenguang/.gemini/config/skills/awesome-design-md/design-md/<brand>/DESIGN.md` and strictly follow its tokens, typography, component styles, layout principles, and guardrails.
   - **To install into a project**: Copy `/Users/guochenguang/.gemini/config/skills/awesome-design-md/design-md/<brand>/DESIGN.md` to `<project-root>/DESIGN.md`.

## Available Design Systems (`./design-md/<brand>/DESIGN.md`)

### AI & LLM Platforms
- `claude` — Anthropic's AI assistant. Warm terracotta accent, clean editorial layout
- `cohere` — Enterprise AI platform. Vibrant gradients, data-rich dashboard aesthetic
- `elevenlabs` — AI voice platform. Dark cinematic UI, audio-waveform aesthetics
- `jobright` — AI job-hunting platform. Spring-mint green, black pill buttons, condensed Titillium headlines
- `minimax` — AI model provider. Bold dark interface with neon accents
- `mistral.ai` — Open-weight LLM provider. French-engineered minimalism, purple-toned
- `ollama` — Run LLMs locally. Terminal-first, monochrome simplicity
- `opencode.ai` — AI coding platform. Developer-centric dark theme
- `replicate` — Run ML models via API. Clean white canvas, code-forward
- `runwayml` — AI creative-tools platform. Editorial film-festival aesthetic, cinematic dark heroes, paper-white reading bands
- `together.ai` — Open-source AI infrastructure. Technical, blueprint-style design
- `voltagent` — AI agent framework. Void-black canvas, emerald accent, terminal-native
- `x.ai` — Stark monochrome, futuristic minimalism

### Developer Tools & IDEs
- `cursor` — AI-first code editor. Sleek dark interface, gradient accents
- `expo` — React Native platform. Dark theme, tight letter-spacing, code-centric
- `lovable` — AI full-stack builder. Playful gradients, friendly dev aesthetic
- `raycast` — Productivity launcher. Sleek dark chrome, vibrant gradient accents
- `superhuman` — Fast email client. Premium dark UI, keyboard-first, purple glow
- `vercel` — Frontend deployment platform. Black and white precision, Geist font
- `warp` — Modern terminal. Dark IDE-like interface, block-based command UI

### Backend, Database & DevOps
- `clickhouse` — Fast analytics database. Yellow-accented, technical documentation style
- `composio` — Tool integration platform. Modern dark with colorful integration icons
- `hashicorp` — Infrastructure automation. Enterprise-clean, black and white
- `mongodb` — Document database. Green leaf branding, developer documentation focus
- `oracle` — Enterprise cloud and database software. Warm neutral ladder, charcoal-only actions
- `posthog` — Product analytics. Playful hedgehog branding, developer-friendly dark UI
- `sanity` — Headless content platform. Dark-first editorial marketing surface, IBM Plex Mono eyebrows, coral-red accent
- `sentry` — Error monitoring. Dark dashboard, data-dense, pink-purple accent
- `supabase` — Open-source Firebase alternative. Dark emerald theme, code-first

### Productivity & SaaS
- `cal` — Cal.com open-source scheduling. Clean neutral UI, developer-oriented simplicity
- `intercom` — Customer messaging. Friendly blue palette, conversational UI patterns
- `linear.app` — Project management for engineers. Ultra-minimal, precise, purple accent
- `mintlify` — Documentation platform. Clean, green-accented, reading-optimized
- `notion` — All-in-one workspace. Warm minimalism, serif headings, soft surfaces
- `resend` — Email API for developers. Minimal dark theme, monospace accents
- `sap` — Enterprise business software. White canvas, flat blue bands
- `zapier` — Automation platform. Warm orange, friendly illustration-driven

### Design & Creative Tools
- `airtable` — Spreadsheet-database hybrid. Colorful, friendly, structured data aesthetic
- `clay` — Creative agency. Organic shapes, soft gradients, art-directed layout
- `figma` — Collaborative design tool. Vibrant multi-color, playful yet professional
- `framer` — Website builder. Bold black and blue, motion-first, design-forward
- `miro` — Visual collaboration. Bright yellow accent, infinite canvas aesthetic
- `webflow` — Visual web builder. Blue-accented, polished marketing site aesthetic

### Fintech & Crypto
- `binance` — Crypto exchange. Bold Binance Yellow on monochrome
- `coinbase` — Crypto exchange. Clean blue identity, trust-focused, institutional feel
- `kraken` — Crypto trading platform. Purple-accented dark UI, data-dense dashboards
- `mastercard` — Global payments network. Warm cream canvas, orbital pill shapes, editorial warmth
- `mercury` — Startup banking platform. Ink-violet night world, indigo action pill
- `nerdwallet` — Personal finance comparison. Deep spruce green, mint washes
- `revolut` — Digital banking. Sleek dark interface, gradient cards, fintech precision
- `stripe` — Payment infrastructure. Signature purple gradients, weight-300 elegance
- `wise` — International money transfer. Bright green accent, friendly and clear

### E-commerce & Retail
- `airbnb` — Travel marketplace. Warm coral accent, photography-driven, rounded UI
- `meta` — Tech retail store. Photography-first, binary light/dark surfaces, Meta Blue CTAs
- `mydealz` — Deals community. Dense white-card feed, hot and cold voting pill
- `nike` — Athletic retail. Monochrome UI, massive uppercase Futura, full-bleed photography
- `shopify` — E-commerce platform. Dark-first cinematic, neon green accent
- `starbucks` — Coffee retail flagship. Four-tier earth-green system, warm cream canvas

### Media & Consumer Tech
- `1win` — Near-black canvas, vivid green action color, dense tile rails
- `aljazeera` — Global news network. Flat white paper, dense Roboto headlines, orange signature
- `apple` — Consumer electronics. Premium white space, SF Pro, cinematic imagery
- `dji` — Drone and camera maker. Studio product tiles, engineering-blue pills
- `hp` — Pure white canvas, HP Electric Blue signal CTA, geometric Forma DJR Micro
- `ibm` — Enterprise technology. Carbon design system, structured blue palette
- `nvidia` — GPU computing. Green-black energy, technical power aesthetic
- `oura` — Smart ring wellness brand. Warm paper cream, editorial serif, earth-tone accents
- `pinterest` — Visual discovery platform. Red accent, masonry grid, image-first
- `playstation` — Gaming console retail. Three-surface channel layout, cyan hover-scale
- `spacex` — Space technology. Stark black and white, full-bleed imagery, futuristic
- `spotify` — Music streaming. Vibrant green on dark, bold type, album-art-driven
- `theverge` — Tech editorial media. Acid-mint and ultraviolet accents, Manuka display type
- `uber` — Mobility platform. Bold black and white, tight type, urban energy
- `vodafone` — Global telecom brand. Monumental uppercase display, Vodafone Red chapter bands
- `wired` — Tech magazine. Paper-white broadsheet density, custom serif, ink-blue links

### Automotive
- `bmw` — Luxury automotive. Dark premium surfaces, precise German engineering aesthetic
- `bmw-m` — Performance automotive. Motorsport-inspired contrast, M color accents
- `bugatti` — Luxury hypercar. Cinema-black canvas, monochrome austerity
- `ferrari` — Chiaroscuro black-white editorial, Ferrari Red with extreme sparseness
- `lamborghini` — True black cathedral, gold accent, LamboType Neo-Grotesk
- `renault` — Vivid aurora gradients, NouvelR proprietary typeface, zero-radius buttons
- `tesla` — Radical subtraction, cinematic full-viewport photography, Universal Sans

### Retro Web (Nostalgia)
- `dell-1996` — Catalog-era 1996 enterprise web
- `nintendo-2001` — Y2K "console chrome" web
