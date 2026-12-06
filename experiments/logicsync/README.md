# The Facade Is Yours — moved

LogicSync firmware, visitor controls, artist studio and SDK now live in the
standalone [facadeisyours repository](https://github.com/madshobye/facadeisyours).
The local checkout is the sibling `../facadeisyours` directory relative to the
Portal repository root. See its README for build, test and serving instructions.

The visitor interface still uses the online Portal MQTT helper; Portal library
files stay in this repository. Historical ignored `.private/`, `artifacts/` and
`.venv/` material remains here locally and is not published. Existing private
keys remain in `~/.codex/memories/logicsync-private/`.

Migration prepared on 2026-12-06. The standalone initial commit is `6692a11`.
GitHub push and Pages activation are pending GitHub authentication on this machine.
