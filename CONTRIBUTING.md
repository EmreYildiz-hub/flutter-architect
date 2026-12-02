# Contributing

Thanks for helping! Bug reports, ideas and pull requests are welcome.

## Setup

```bash
npm install
npm run build
```

Press `F5` in VS Code to start an Extension Development Host with the fixture Flutter project.

## Before opening a pull request

```bash
npm run test:all        # typecheck, lint, unit and integration tests
npm run test:flutter    # if you changed generated Dart code (needs Flutter)
```

- Generated Dart code must stay `dart format`-clean and pass `flutter analyze` with no issues.
- Every user-facing string goes through `src/localization/en.ts` and `tr.ts`.
- Code under `src/core`, `src/generators`, `src/analyzers` and `src/templates` must not import `vscode`.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/TESTING.md](docs/TESTING.md).
