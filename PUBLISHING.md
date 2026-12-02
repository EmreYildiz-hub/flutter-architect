# Publishing Flutter Architect

## 1. Replace the placeholders

| File | Field | Placeholder | Replace with |
|---|---|---|---|
| `package.json` | `publisher` | `your-publisher-id` | Your Marketplace publisher ID |
| `test/integration/*.test.ts` | `EXTENSION_ID` | `your-publisher-id.flutter-architect` | `<publisher>.flutter-architect` |
| `LICENSE` | copyright holder | `Flutter Architect contributors` | Your name or organisation (optional) |

The repository is https://github.com/EmreYildiz-hub/flutter-architect.

The README uses relative image links (`media/screenshots/*.png`). `vsce` rewrites them to your repository's
raw URLs, so the **repository must be public** and contain the screenshots for the images to show on the
Marketplace. (The walkthrough uses the same images from inside the extension and works without a repository.)

## 2. Create a publisher

1. Sign in at <https://marketplace.visualstudio.com/manage> and create a publisher.
2. In Azure DevOps create a Personal Access Token: *Organization: All accessible organizations*,
   *Scopes: Marketplace → Manage*.

## 3. Verify and package

```bash
npm ci
npm run test:all
npm run test:flutter     # optional but recommended; needs Flutter and network
npm run package          # → flutter-architect-<version>.vsix
npx vsce ls              # list the files that go into the package
```

Smoke-test the VSIX: `code --install-extension flutter-architect-<version>.vsix`, then open a Flutter
project, run the wizard in a throw-away project and check the walkthrough (*Help → Welcome*).

## 4. Publish

```bash
npx vsce login <publisher-id>
npx vsce publish                 # or: npx vsce publish minor / patch
```

Optional — Open VSX (VSCodium, Cursor …): create a token at <https://open-vsx.org>, then
`npx ovsx publish flutter-architect-<version>.vsix -p <token>`.

Before every release: update `CHANGELOG.md`, bump the version, run the tests and package again.
