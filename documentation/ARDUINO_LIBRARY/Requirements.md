# Arduino Library Manager — Requirements for Acceptance

Structured breakdown of what's required for a library to be accepted into the Arduino Library Manager index, based on Arduino's official documentation and the `arduino/library-registry` repo.

## 1. File & Folder Structure (Arduino Library 1.5 Specification)

Your repo needs to follow this general layout:

```
YourLibrary/
├── library.properties       ← required, root of repo
├── keywords.txt              ← optional, for IDE syntax highlighting
├── src/
│   ├── YourLibrary.h
│   └── YourLibrary.cpp
├── examples/
│   └── BasicUsage/
│       └── BasicUsage.ino
└── extras/                   ← optional, docs/datasheets etc.
```

Key structural rules: the library root folder name must start with a basic letter (A-Z or a-z) or number (0-9), followed by basic letters, numbers, underscores (_), dots (.) and dashes (-), with a maximum length of 63 characters. Only the `src` folder is added to the include search path, and header files in the root `src/` folder form a de facto interface — internal headers should go in a subfolder.

## 2. The `library.properties` File

This is the core metadata file. It must be located in the root directory. Every field is UTF-8 encoded, and unless noted otherwise, all fields are required.

Example:

```
name=WebServer
version=1.0.0
author=Cristian Maglie <c.maglie@example.com>, Pippo Pluto <pippo@example.com>
maintainer=Cristian Maglie <c.maglie@example.com>
sentence=A library that makes coding a Webserver a breeze.
paragraph=Supports HTTP1.1 and you can do GET and POST.
category=Communication
url=http://example.com/
architectures=avr
includes=WebServer.h
depends=ArduinoHttpClient
```

**Field-by-field notes:**

| Field | Notes |
|---|---|
| `name` | Must not start with "Arduino" for 3rd-party libraries — names starting with Arduino are reserved for official Arduino libraries. Also locked once accepted — renaming later requires a manual request. |
| `version` | Should be semver compliant — "1.2.0" is correct, "1.2" is accepted, but "r5", "003", "1.1c" are invalid. |
| `author` | Names/emails, comma-separated. |
| `sentence` / `paragraph` | `paragraph` is a longer description — `sentence` is always prepended to it, so `paragraph` should start with a second sentence. |
| `category` | Must be one of: Display, Communication, Signal Input/Output, Sensors, Device Control, Timing, Data Storage, Data Processing, Other, Uncategorized (default). |
| `url` | The library's project URL (e.g. GitHub page), used for "More info" links in Library Manager. |
| `architectures` | Defaults to `*` (all architectures) if the library doesn't contain architecture-specific code. |
| `depends` | Optional comma-separated list of dependencies; version constraints supported, e.g. `depends=ArduinoHttpClient (>=1.0.0)`. |

## 3. Requirements for Admission to the Library Manager Index

Per the official FAQ, a submission must meet **all** of the following:

- The library must be something of potential value to the Arduino community.
- The submitter must behave in a responsible manner.
- The library must be fully compliant with the Arduino Library Specification.
- The library must have a `library.properties` file, in compliance with the Arduino Library 1.5 format, located in the root of the repository.
- The library must not have the same `library.properties` `name` value (regardless of case) as another library previously added to the Library Manager list.
- For 3rd party libraries, the `name` field must not start with "Arduino".
- The library repository must not contain any `.exe` files.
- The library repository must not contain a `.development` file.

Additional repo/release-level requirements:

- The library repository must have a Git tag (or release), compliant with all requirements at the time of that tag.
- The repository must be hosted on a major Git-hosting site like GitHub, BitBucket, or GitLab.

For **updating** an already-listed library:

- The `version` property in `library.properties` must not be the same as it was in a previously-added tag.

## 4. Other Format Details Worth Knowing

- **`.development` file**: Normally the Arduino IDE treats library contents as read-only to prevent accidental edits to examples. Adding a `.development` file to the root disables this — but the Library Manager indexer will not pick up releases containing this file, so make sure it's not in your tagged release.
- **Precompiled binaries**: optional, placed at `src/{build.mcu}/` with filenames starting with `lib` (e.g. `libFoo.a`); for ARM cores an extra subfolder level `src/{build.mcu}/{build.fpu}-{build.float-abi}` can be used.
- **`keywords.txt`**: colors recognized keywords in the IDE editor.

## 5. Validate Before Submitting: Arduino Lint

Arduino provides an official CLI tool to check compliance automatically before you submit: Arduino has created a command line tool to check libraries for compliance with all the Library Manager requirements, and it's also available as a GitHub Actions action for continuous compliance checking. Given a project already on GitHub, wiring this into a GitHub Actions workflow is a low-effort way to catch problems before opening the PR.

## 6. Submission Process (Once Compliant)

1. Fork `arduino/library-registry`.
2. Add your repo's URL to `repositories.txt`.
3. Open a pull request.
4. The library will be automatically checked for compliance as soon as the pull request is submitted. If no problems were found, the pull request will be immediately merged and the library will be available for installation via Library Manager within a day's time. If any problems are found, a bot will comment on the pull request to tell you what is wrong.
5. For future updates, the indexer checks for new releases every hour and will eventually fetch and publish the new release — just bump the version and tag again.



## 7. Doing the First Submission (RoboReach Library Status)

As of writing, the RoboReach library's `main` branch has no Git tags. `library.properties` says `version=1.1.0` (ESP32 + ESP8266 support), but the registry only reads tagged commits (or GitHub Releases, which create a tag automatically) — it ignores commit messages and whatever `library.properties` says on an untagged branch. So the first real step is not code changes, it's tagging.

Steps to submit for the first time:

1. Confirm the commit on `main` you want as the first public release is fully compliant (correct `library.properties`, no `.exe` or `.development` files, examples present).
2. Tag that commit and push the tag (match the tag to the current
   `library.properties` version, `1.1.0`):
   ```
   git tag -a v1.1.0 -m "Version 1.1.0 - ESP8266 motor-board support"
   git push origin v1.1.0
   ```
   A GitHub Release created from that commit works too — it tags automatically.
3. Run `arduino-lint --compliance strict` locally against the repo root to catch anything before submitting.
4. Fork `arduino/library-registry`, add `https://github.com/NotPamusa/RoboReach` to `repositories.txt`, open a PR.
5. The registry bot checks compliance automatically on the PR. If clean, it merges immediately and the library appears in Library Manager within about a day.

## 8. Versioning Workflow Going Forward

Once the library is listed, every future release follows the same small loop:

1. Make your changes on `main` as normal (no need to tag every commit — only ones you intend as a release).
2. When ready to release, bump `version=` in `library.properties` to a new, higher semver value and commit that change.
3. Tag that commit and push the tag:
   ```
   git tag -a vX.Y.Z -m "Short description of the release"
   git push origin vX.Y.Z
   ```
4. That's it — no need to touch `library-registry` again. The indexer polls hourly and will pick up the new tag automatically.

Rules to keep in mind:

- **Never reuse or lower a version number.** Once a version has been tagged and picked up by the registry, that version string is permanently spent, even if the tag is later deleted.
- **Tag prefix consistency**: whether you use `v1.0.3` or `1.0.3`, keep it consistent across releases.
- **The tag is the source of truth**, not the commit message or the latest state of `main`. If `library.properties` on `main` says `1.0.5` but the last tag was `v1.0.2`, the registry still only knows about `1.0.2` until a new tag is pushed.
