# Testing Flutter Architect

| Command | What runs | Needs |
|---|---|---|
| `npm test` | typecheck, ESLint, unit tests (Mocha, no VS Code) | Node |
| `npm run test:integration` | integration tests inside a downloaded VS Code | Node, network on first run |
| `npm run test:all` | both of the above | |
| `npm run test:flutter` | generates into real Flutter projects; `flutter pub add`, `build_runner`, `dart format`, our own Project Analyzer, `flutter analyze`, `flutter test` | Flutter SDK, network (pub.dev) |

## Golden Flutter scenarios (`npm run test:flutter`)

Every scenario creates a fresh `flutter create` project and then:

1. generates the architecture and checks it is **already** `dart format`-clean, analyzer-clean and its widget test passes;
2. adds two features (one with a Turkish name, one with a different state management), routes their pages,
   generates a model, two widgets and a page, routes the page, registers two hand-written dependent classes,
   adds the missing network/storage layer and generates a feature from a custom template;
3. runs our Project Analyzer (no errors allowed), `dart format`, `flutter analyze` (no issues at all) and `flutter test`.

| # | Architecture | State | DI | Data access | Network | Routing | Models | Storage |
|---|---|---|---|---|---|---|---|---|
| 1 | Pragmatic | Cubit | GetIt | Service + IService | Dio | GoRouter | Manual | Prefs |
| 2 | Clean | Bloc | GetIt + Injectable | Repository + DataSource | HTTP | AutoRoute | Freezed | Both |
| 3 | Feature-first | None | Riverpod | Service + IService | Custom | Navigator 1.0 | json_serializable | Secure |
| 4 | Custom | Both | Provider | Custom | None | Navigator 2.0 | Manual | Custom |
| 5 | Pragmatic | Cubit | Manual | Service + IService | Dio | None | Manual | None |
| 6 | Pragmatic | None | GetIt | Service + IService | None | GoRouter | Manual | None |

## Required scenarios → tests

| # | Scenario | Covered by |
|---|---|---|
| 1 | Create a Flutter project from scratch | `integration/newProject.test.ts`; every golden scenario starts with `flutter create` |
| 2 | Analyze an existing project | `unit/phase5.test.ts` (Project Analyzer), `integration/phase5.test.ts`, golden self-analysis |
| 3 | Architecture with Cubit | golden 1, 5; `unit/architectureGenerator`, `unit/featureGenerator` |
| 4 | Architecture with Bloc | golden 2; `unit/featureGenerator` “separates Bloc, event and state” |
| 5 | State management None | golden 3, 6; “generates no state management files”, “no state files when None” |
| 6 | DI with GetIt | golden 1, 6; “registers services with GetIt”, “registers … above the marker” |
| 7 | Injectable + GetIt | golden 2; “prepares injectable annotations”, “annotates the class for Injectable” |
| 8 | Riverpod | golden 3; “uses Riverpod providers and no service locator”, “wires Riverpod through providers” |
| 9 | Provider | golden 4; “uses MultiProvider”, “adds a Provider entry” |
| 10 | Service + IService | golden 1, 3, 5, 6; “creates the pragmatic feature-first layout” |
| 11 | Repository + DataSource | golden 2; “uses Repository + DataSource”, “builds the Clean Architecture chain” |
| 12 | Routing None | golden 5; “creates no router files when routing is None”, “reports pages that cannot be routed” |
| 13 | Dio | golden 1, 5; “adds Dio to a project without network” |
| 14 | Overwrite safety | `unit/fileTransaction` “never overwrites … without explicit acceptance”, “refuses to write when a file changed after the preview”; `integration/wizard` “keeps unapproved files” |
| 15 | Same feature twice | `integration/generators` “treats a repeated feature as existing”; `integration/wizard` “is idempotent” |
| 16 | Invalid file and folder names | `unit/naming`, `unit/pathValidation`, `unit/protocol`; `integration/generators` “rejects invalid names and fields” |
| 17 | Packages already installed | `unit/packageRequirements` “skips packages that are already installed”; `integration/wizard` preview |
| 18 | User cancels during the operation | `unit/fileTransaction` “rolls back when the user cancels”, “rolls back everything when a write fails” |
| 19 | Webview closed | `integration/extension` “opens a single dashboard and can reopen it after closing” |
| 20 | File paths on different operating systems | `unit/projectSummary` Windows drive paths, `unit/pathValidation` reserved names and backslashes, `unit/featureGenerator` CRLF line endings |

CI tip: run `npm run test:all` on Windows, macOS and Linux runners and `npm run test:flutter` on one runner
with Flutter installed (it takes a few minutes because of `build_runner`).
