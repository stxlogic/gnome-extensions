# GNOME Shell Extension: Draggable Transparent Hello World

Use this guidance when creating or modifying a GNOME Shell extension that displays a small, draggable “Hello, world” element directly on the desktop.

## Goal

Create a GNOME Shell extension that adds a visible “Hello, world” label in a transparent, window-like panel. The user can drag the panel around the desktop. It should be a Shell UI actor, not a separate GTK application window.

## Implementation

- First inspect the repository, installed GNOME Shell version, existing extension structure, and any project instructions. Preserve existing conventions and target the Shell versions declared by the project.
- For a new extension, provide the standard extension metadata and entry point (`metadata.json` and `extension.js`); add `stylesheet.css` if styling is needed. Keep the implementation small and use the Shell/St APIs already used by that project.
- Add the panel to the Shell UI layer (for example, the overview-independent stage/UI group used by the targeted Shell version). Give it a text child displaying “Hello, world”.
- Make the panel background and border transparent; keep the text legible with an appropriate foreground color and, if needed, a subtle text shadow. Do not set the whole actor’s opacity to zero, since that would also hide its text.
- Make the panel reactive and implement dragging using the target Shell version’s supported Clutter pointer events. On press, record the pointer-to-panel offset; on motion, update the panel position; on release, stop dragging. Disconnect event handlers and remove the actor when the extension is disabled.
- Position the panel within the visible stage and avoid obscuring or intercepting unrelated Shell controls. Keep drag handling confined to the panel.
- Follow the lifecycle of the targeted GNOME Shell API: create actors on enable, release signal connections and remove actors on disable, and do not retain stale global actors across reloads.
- Avoid depending on private APIs unless required for the declared Shell version. If API differences matter, use the project’s declared compatibility range rather than assuming one Shell release.

## Validation

- Run the repository’s lint, build, and test commands, if present.
- Validate extension metadata and packaging with the GNOME extension tooling available for the target environment.
- Test in a GNOME Shell session: enabling the extension shows readable “Hello, world” text on a transparent panel; dragging moves it smoothly; releasing leaves it in place; disabling and re-enabling does not leave duplicate actors or signal handlers.
- If the current environment has no GNOME Shell session, report that runtime interaction could not be tested and state which static checks were run.

## Acceptance criteria

- The extension is installable/enablable for its declared GNOME Shell versions.
- The desktop shows a transparent, window-like element with visible “Hello, world” text.
- The user can reposition it by dragging, and it does not require launching a separate application.
- Disable/re-enable and extension reload clean up correctly.