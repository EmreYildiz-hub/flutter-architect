# Flutter Architect — System Architecture

> "Build your Flutter architecture your way."

This document is the engineering blueprint of the extension. It is kept in sync
with the code; each phase updates the "Status" column below.

## 1. Guiding principles

| Principle | Consequence in code |
|---|---|
| Never harm the user's project | All writes go through one `FileTransaction` (plan → preview → confirm → apply → rollback on error). Nothing else touches disk. |
| One source of truth | Every generator reads the same resolved `ArchitectureConfig` (project config + feature override). |
| One naming authority | Every file and class name comes from `NamingService`. Generators never concatenate names themselves. |
| Generate only what was chosen | Generators are selected by the config; unselected technologies produce zero files. |
| Offline & private | No network calls, no telemetry, no server. Package versions ship inside the extension. |
| Testable without VS Code | Core logic (`src/core`, `src/generators`, `src/localization`) never imports `vscode`. Only adapters do. |

## 2. Layered design

```
┌──────────────────────────────────────────────────────────────┐
│ VS Code surface   commands/ · providers/ · webview/ (host)   │  imports vscode
├──────────────────────────────────────────────────────────────┤
│ Application       services that orchestrate a use case       │
│                   (InitializeArchitecture, CreateFeature…)    │
├──────────────────────────────────────────────────────────────┤
│ Core (pure TS)    config · naming · validation · generators   │  no vscode import
│                   templates · analyzers · package catalog     │
├──────────────────────────────────────────────────────────────┤
│ Ports             FileSystemPort, ProcessPort (dart format)   │  implemented by adapters
└──────────────────────────────────────────────────────────────┘
```

The webview UI (`src/webview/ui`) is a separate browser bundle. It talks to the
host only through the typed message protocol in `src/webview/protocol.ts`; the
host validates every incoming message before acting on it.

## 3. Source layout (target)

```
src/
  extension.ts                 activation, wiring
  commands/                    command ids + handlers (thin)
  providers/                   tree views, status bar
  webview/                     DashboardPanel (host), protocol, html, ui/ (browser)
  core/
    features/                  capability catalog (section, status, future tier)
    flutter/                   pubspec parsing, package catalog, project detection
    config/                    ArchitectureConfig schema, defaults, load/save, override merge
    naming/                    NamingService (snake/Pascal/camel, TR transliteration, singularize)
    validation/                identifier & path validation (path traversal guard)
    filesystem/                FileTransaction, dry-run, conflict detection, rollback
    package_manager/           pubspec edits with pinned, compatible versions
  generators/
    architecture/ feature/ cubit/ bloc/ service/ model/ widget/ page/
    routing/ dependency/ network/ storage/ theme/
  templates/                   logic-less {{placeholder}} engine for custom templates (no code execution)
  analyzers/                   project analyzer (read-only)
  localization/                en (default), tr
test/
  unit/  integration/  fixtures/
```

Folders are created when their phase starts — no empty placeholder modules.

## 4. Generator pipeline

```
user input ─► resolve config (project + feature override)
           ─► NamingService builds a NameSet for the feature/entity
           ─► each enabled generator returns FilePlan[] (path, content, kind: create|modify)
           ─► conflict check (existing files, same feature name)
           ─► preview (dashboard diff list / dry-run report)
           ─► user confirms
           ─► FileTransaction.apply()  (rollback on any failure)
           ─► optional: dart format on written files, flutter analyze summary
```

A generator is a pure function `(context) => FilePlan[]`. It never writes files,
so every generator is unit-testable with snapshot-style assertions.

Modifications to existing files (DI registration, router entries, pubspec) are
*anchored insertions*: the generator locates a marker or a known structure and
inserts; if it cannot, it reports a manual step instead of rewriting the file.

### Package versions

Versions are not hard-coded. The wizard adds missing packages with one `flutter pub add` call, so pub picks
the newest versions that are compatible with each other *and* with the user's Flutter SDK, and writes caret
constraints. (A static version table broke on real SDKs: e.g. stable Freezed and injectable_generator
cannot be resolved together on Dart 3.12.) Generation itself stays fully offline.

### Golden Flutter check

`npm run test:flutter` generates six choice combinations (covering every option value) into fresh
`flutter create` projects and requires `flutter pub add`, `build_runner` (when needed),
`dart format --set-exit-if-changed`, `flutter analyze` and `flutter test` to pass.

## 5. Configuration model

Stored per project at `.flutter_architect/config.json`:

```json
{
  "$schemaVersion": 1,
  "architecture": "pragmatic_feature_first",
  "stateManagement": "cubit",
  "dependencyInjection": "get_it",
  "dataAccess": "service_interface",
  "network": "dio",
  "routing": "go_router",
  "modelGeneration": "manual",
  "storage": "both",
  "theme": "light_dark",
  "features": {
    "orders": { "stateManagement": "bloc" }
  }
}
```

* Validated on load; unknown keys are preserved, invalid values are reported, never silently fixed.
* Incompatible combinations (e.g. `riverpod` DI + `get_it`) are rejected by a rule table, not ad-hoc ifs.
* Changing settings never rewrites existing code; the dashboard shows a "what would change" summary.

## 6. Dashboard

* One `WebviewPanel` singleton, eight sections: Overview, Architecture, Features,
  Generators, Templates, Project Analysis, Settings, Documentation.
* Theming exclusively through `--vscode-*` CSS variables → light, dark and high contrast work automatically.
* Strict CSP with a per-render nonce; no remote resources; DOM built with `textContent` (no HTML injection from pubspec data).
* UI state (current section) is persisted with `vscode.setState`, so hiding/reopening restores the view.

## 7. Localization

* Extension UI strings: `src/localization/{en,tr}.ts`. `tr` is typed against `en`, so a missing key is a compile error.
* Contribution strings (command titles, settings): `package.nls.json` / `package.nls.tr.json`.
* Language setting `flutterArchitect.language`: `auto` (follows VS Code), `en`, `tr`.
* Generated Dart code is always English.

## 8. Free / Pro readiness

The capability catalog (`src/core/features/featureCatalog.ts`) is the single place
that declares what exists, and every entry has a `tier` (`free` today for all). When
Pro work starts, an `EntitlementService` answers `isEnabled(capability)` from that tier
and commands/UI check it in one place. Until then, no licensing code ships.

Candidate Pro capabilities: template collections, advanced analysis rules, batch
feature generation, team architecture standards, advanced generation settings.

## 8b. Security

* Restricted Mode: writes and tool execution require a trusted workspace (`ensureTrusted`).
* Webview: strict CSP with nonce, DOM built with `textContent`, every message validated on the host.
* Paths: every write goes through `checkRelativePath` and stays inside the project root.
* Templates: logic-less placeholders, never executed; imported bundles are size- and path-checked.

## 9. Test strategy

| Level | Tooling | Covers |
|---|---|---|
| Unit | Mocha + Node `assert`, no VS Code | naming, config validation, every generator's FilePlan output, pubspec parsing, path validation, localization parity, protocol guards |
| Integration | `@vscode/test-cli` + `@vscode/test-electron` | activation, command registration, dashboard open/close, file transaction against a fixture workspace |
| Golden Flutter check | `npm run test:flutter` | generate into a temp Flutter project, run `dart format --set-exit-if-changed` and `flutter analyze` |

## 10. Phase status

| Phase | Scope | Status |
|---|---|---|
| 1 | Infrastructure, TypeScript, Extension API, Dashboard, commands | ✅ Done |
| 2 | Architecture Wizard, configuration, dynamic architecture (+ FileTransaction pulled forward) | ✅ Done |
| 3 | Feature, Cubit / Bloc / Service / Model / Widget / Page generators, Naming Generator | ✅ Done |
| 4 | DI, Routing, Network, Storage generators | ✅ Done |
| 5 | Project Analyzer, Custom Templates, safe file operations | ✅ Done |
| 6 | Localization completion, tests, docs, Marketplace, VSIX | ✅ Done (1.0.0) |
