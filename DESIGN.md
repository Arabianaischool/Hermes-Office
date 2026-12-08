# Hermes Office visual system

## Direction
An architectural cutaway office: sunlit oak flooring, off-white walls, black window mullions, muted upholstery, real human GLB figures, and compact dark UI chrome. The first view shows the entire staffed workplace and glass meeting room from an elevated angle. Camera presets move smoothly among workstations, meeting room, lounge, and plan view.

## Palette
Oak `#b68b5c`, chalk `#f5f2ec`, ink `#1d2525`, glass frame `#202728`, foliage `#486854`, upholstery `#789285`, accent `#b96d47`. UI panels use warm white and ink, with deliberate depth and no glow.

## Colors
The implemented UI uses ink `#20302c` for primary text and camera controls, warm panel white `#fbfaf6`, dark green `#2d4137` for user messages, and terracotta `#ad6948` for the meeting action. Muted green gray supports controls and metadata. Worker status green `#4caa78` is reserved for verified office work; gray means unknown, not idle.

## Layout
The canvas takes the viewport behind restrained top and bottom toolbars. Employee chat and management appear as right drawers. The room is navigable by drag and zoom as well as presets. Mobile keeps the 3D scene visible behind a full-height drawer.

## Typography
Clear sans-serif UI with strong numerals and Arabic-capable fallback. Buttons use short action labels. The 3D space, not textual marketing copy, leads the experience.

## Components
Camera and main navigation use compact rounded controls over the scene. Right-side drawers hold employee details, conversation history, meeting setup, and activity. Conversation bubbles distinguish the user in dark green from agents in pale green gray, with names above each message. Form controls have visible accent focus rings. On mobile, the drawer fills the available height while the scene remains behind it; Arabic reverses drawer and caption placement.
