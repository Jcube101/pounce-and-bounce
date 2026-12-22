# Learnings

- **Long polling over WebSockets:** passes through any proxy, recovers by itself when a phone wakes, and needs no library.
- **Plain Python over FastAPI:** the same folder has to run on a borrowed laptop with no internet.
- **Set content types by hand:** Windows can report `.js` as plain text, which browsers then refuse to run.
- **PIN limits are per device:** a shared limit would let one guest lock the host out.
- **Step numbers on host actions:** a double tap must not skip a question.
- **Route on the raw path:** an Access app scoped to `/admin` does not read `%2F` as a slash, but the app decoded the path first. `/admin%2Fapi%2Fexport` skipped the login and reached the admin API with only the PIN. The app now matches the path as sent and decodes only file names (PR #1). `urlparse` also split `;x` off as parameters, so `/admin;x` served the admin page while the proxy saw a different path; `urlsplit` keeps it in the path. Try encoded paths and `;x` against any path-scoped rule.
- **Measure text, do not just look:** the blob avatars (PR #2) passed the overlap and clipping checks and looked fine, but projector column initials had shrunk from 27px to 12px at 1280×720, and from 40px to 18px at 1920×1080. It showed only when a Playwright script read each initial's drawn size (font size times the SVG scale), old build against new, with 8 teams. PR #3 brought them to 22px and 33px, about 80% of the old size, because the outline takes room.
