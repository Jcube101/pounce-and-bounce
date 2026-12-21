# Learnings

- **Long polling over WebSockets:** passes through any proxy, recovers by itself when a phone wakes, and needs no library.
- **Plain Python over FastAPI:** the same folder has to run on a borrowed laptop with no internet.
- **Set content types by hand:** Windows can report `.js` as plain text, which browsers then refuse to run.
- **PIN limits are per device:** a shared limit would let one guest lock the host out.
- **Step numbers on host actions:** a double tap must not skip a question.
