# Changelog

All notable changes to Flutter Architect are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.3.0] - 2027-01-01

### Added
- Versioned API (`exports.v1`) for companion extensions: wizard options, preview, apply, feature
  creation and undo. It never changes existing files and never opens a dialog.

## [1.2.0] - 2026-12-03

### Changed
- **Scaffold Feature** now asks how to generate the model: **plain Dart class** (e.g. `class AuthModel` with
  hand-written `fromJson` / `toJson`, `copyWith`, `==` — no `.g.dart`, no `build_runner`), **json_serializable**
  (`.g.dart` + `build_runner`) or **Freezed**. The project's saved setting is preselected, so pressing Enter keeps
  the previous behaviour; a different choice is saved to `.flutter_architect/config.json` and preselected for the
  next features.

## [1.1.0] - 2026-12-03

### Added
- **Scaffold Feature** (`Flutter Architect: Scaffold Feature`, Explorer right-click on a folder,
  `Ctrl+Alt+Shift+F` / `Cmd+Alt+Shift+F`): asks only for the feature name and fills `lib/features/<name>` with
  everything the saved architecture calls for — model, data layer (service / repository / data source), Cubit or
  Bloc with its state (asks which one when the project uses both), list and detail pages, list tile widget, DI
  registration and routes. Shows the files and missing packages for approval before writing.
- **Create Common Widget** (`Flutter Architect: Create Common Widget`, Explorer right-click, `Ctrl+Alt+Shift+W` /
  `Cmd+Alt+Shift+W`): asks for a name (e.g. `custom_text_form_field` → `CustomTextFormField`), stateless (default)
  or stateful, and the Flutter widget to wrap — `TextFormField`, `ElevatedButton`, `FilledButton`,
  `OutlinedButton`, `TextButton` or `DropdownButtonFormField`. The parameters the wrapped widget needs become
  constructor fields (e.g. `required this.textEditingController` → `controller: textEditingController`;
  `items` / `onChanged` / `value` for a generic `CustomDropdown<T>`; `onPressed` / `text` for buttons). Created in
  the clicked folder under `lib/`, otherwise in `lib/shared/widgets`.
- **Dio network layer interceptors** in `lib/core/network/interceptors/`: `AuthInterceptor` (Bearer token from a
  `tokenProvider`), `UnauthorizedInterceptor` (401 → `onUnauthorized` callback for sign-out or token refresh) and
  `RetryInterceptor` (retries idempotent requests after timeouts, connection errors and 502/503/504 with
  backoff). `NetworkManager` takes `tokenProvider`, `onUnauthorized` and `maxRetries`, exposes `dio`, accepts
  `Options` and query parameters on every method and maps 401/403/5xx to clear `NetworkException` messages.
  Also added by "Add Network" (Dio). No URLs, keys or tokens are generated.

### Fixed
- With GetIt + Injectable, features whose entity shares a name with an injectable class (e.g. "orders" →
  `Order`, "environments" → `Environment`) no longer fail with `ambiguous_import`: the injectable import now
  hides the clashing name.

## [1.0.0] - 2026-12-02

First public release.

### Highlights
- **Architecture Wizard**: architecture (Pragmatic Feature-First, Clean, Feature-First, Custom), state management
  (Cubit, Bloc, both, none), DI (GetIt, GetIt + Injectable, Riverpod, Provider, manual), data access, network
  (Dio, HTTP), routing (GoRouter, AutoRoute, Navigator 1.0/2.0), models (manual, json_serializable, Freezed),
  storage and theme. Only what you choose is generated.
- **Generators**: Feature, Cubit, Bloc, Service, Model, Widget, Page, Register Dependency, Generate Routing,
  Add Network, Add Storage — all following your architecture.
- **Project Analysis** (read-only) and **custom templates** shared through the repository.
- **Safe by design**: preview and approval for every file, dry run, all-or-nothing writes, undo, Restricted Mode.
- English and Turkish interface; works offline; generated code is checked with `flutter analyze` and `flutter test`.

### Added
- **Get started walkthrough** (Help → Welcome) with five steps and screenshots.
- **Restricted Mode support**: in untrusted workspaces Flutter Architect only reads and analyzes; generating
  files, adding packages and running Flutter tools require trust. Virtual workspaces are declared unsupported.
- Capabilities carry a `free`/`pro` tier so future Pro features can be gated in one place; everything in 1.0 is free.
- Test matrix documenting how every required scenario is covered (`docs/TESTING.md`).

### Changed
- Flutter 3.47+ projects (which depend on `material_ui`) get `package:material_ui/material_ui.dart` imports
  instead of the deprecated `package:flutter/material.dart`; older projects keep the Flutter import.
- On Windows, a missing Flutter SDK is reported as “Flutter SDK not found” instead of a cmd.exe error.
- Errors while writing files (a file changed after the preview, a blocked path, a failed write) are shown in
  the interface language, including whether the run was rolled back.
- Marketplace metadata: categories, keywords, pricing, screenshots in both READMEs.

## [0.5.0] - 2026-12-02

### Added
- **Project Analysis** (read-only): folder structure, detected stack, broken imports and `part` files,
  imported packages missing from `pubspec.yaml`, unused dependencies, duplicate folders and similar
  features, several state management / DI / routing packages, missing architecture files and
  configuration/package mismatches. Findings link to the file and line; the report can be exported as Markdown.
- **Custom templates** stored in the project (`.flutter_architect/templates/<id>/`): create one from a
  built-in generator (complete feature, Cubit, Bloc, model + data layer, model, page), edit the files,
  generate from it with the usual preview, export it as a single JSON file and import it in another project.
  Templates use logic-less `{{placeholders}}` — nothing in a template is executed.
- Undo of the last run survives a window reload.

## [0.4.0] - 2026-12-02

### Added
- **Register Dependency**: registers any class from `lib/` (picked from a list) in the project's DI —
  GetIt (lazy singleton, singleton or factory, as its `I<Name>` interface, constructor dependencies resolved),
  Injectable (annotation on the class), Riverpod (provider in `core/di/providers.dart`), Provider (entry in
  `buildAppProviders`). Manual DI gets a ready-to-paste snippet.
- **Generate Routing**: adds a page to GoRouter (route + `RoutePaths` constant, model passed via `extra`),
  AutoRoute (route entry, `@RoutePage()`, argument imports) or Navigator 1.0 (route table case). Navigator 2.0
  gets step-by-step instructions.
- Feature generator option **Add the pages to the router**.
- **Add Network** (Dio or HTTP) and **Add Storage** (Shared Preferences, Secure Storage, both) for projects
  that started without them: files, `NetworkException`, DI registration and configuration update.
- When an edit cannot be made safely, the preview shows the reason and the code to paste by hand.

### Fixed
- AutoRoute pages with arguments: the argument types are imported into `app_router.dart`, which the
  generated `app_router.gr.dart` part needs.

## [0.3.0] - 2026-12-01

### Added
- **Feature generator** (Features section): model, data layer (Service + IService, Repository + DataSource,
  Service + Repository, Clean use cases and entities), Cubit or Bloc, list/detail/form pages and a list tile,
  following the project's architecture. Per-feature state management overrides are saved to `config.json`.
- **Generators** section: Create Cubit, Bloc, Service, Model, Widget (Stateless, Stateful, Custom with
  properties) and Page (List, Detail, Form, Empty).
- Dependency wiring for every DI choice: GetIt registrations inserted above a marker, Injectable
  annotations, Riverpod providers, Provider `context.read`, manual `AppDependencies`.
- Central Naming Generator: snake/Pascal/camel case, Turkish transliteration, controlled singularization,
  reserved-word checks; field parser for `name: Type` lists.
- Generated code is formatted with the user's `dart format` before the preview.
- Marketplace documentation in English and Turkish: every wizard option and the folder structure it creates.

### Changed
- `npm test` runs without opening VS Code; `test:integration` and `test:all` run the VS Code tests.

## [0.2.0] - 2026-12-01

### Added
- **Architecture Wizard** in the dashboard: architecture type, state management, dependency injection,
  data access, network, routing, model generation, storage and theme, followed by a summary.
- Dynamic architecture generation: only the chosen technologies produce files (Cubit/Bloc observer, GetIt,
  GetIt + Injectable, Riverpod, Provider or manual DI, Dio/HTTP network manager, GoRouter, AutoRoute,
  Navigator 1.0/2.0, Shared Preferences / Secure Storage, light/dark themes, Clean Architecture use cases).
- Project configuration in `.flutter_architect/config.json` with validation, compatibility rules and
  preserved feature overrides and unknown keys.
- Safe file operations: preview with per-file approval for existing files, diff view, dry run report,
  rollback on failure or cancellation, path traversal protection and undo of the last run.
- Missing packages are added with a single `flutter pub add` call (versions compatible with the user's SDK,
  never `any`); generated Dart files are formatted with `dart format`.
- Create a new Flutter project from the dashboard (`flutter create`).
- `npm run test:flutter`: generates six architecture combinations into real Flutter projects and runs
  `build_runner`, `dart format`, `flutter analyze` and `flutter test` on them.

### Fixed
- Project scans requested while a scan was running could return stale results.

## [0.1.0] - 2026-12-01

### Added
- Dashboard with Overview, Architecture, Features, Generators, Templates, Project Analysis, Settings and
  Documentation sections, themed with the active VS Code theme.
- Flutter project detection across single-folder, nested and multi-root workspaces, with a stack overview
  (state management, DI, routing, network, model generation, storage).
- Quick Actions view in the activity bar and an active-project status bar item.
- All Flutter Architect commands in the Command Palette.
- English and Turkish interface (`flutterArchitect.language`).
