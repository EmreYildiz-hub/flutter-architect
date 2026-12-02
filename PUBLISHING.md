# Publishing Flutter Architect

## 1. Replace the placeholders

| File | Field | Placeholder | Replace with |
|---|---|---|---|
| `LICENSE` | copyright holder | `Flutter Architect contributors` | Your name or organisation (optional) |

The publisher is `EmreY` (extension ID `EmreY.flutter-architect`) and the repository is
https://github.com/EmreYildiz-hub/flutter-architect.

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

Global Azure DevOps Personal Access Tokens were retired on **1 December 2026**, so `vsce login` with an
"All accessible organizations" token no longer works. Use one of these instead:

### First release: upload the VSIX in the browser

1. <https://marketplace.visualstudio.com/manage> → publisher **EmreY** → **+ New extension** → **Visual Studio Code**.
2. Upload `flutter-architect-<version>.vsix` and wait for the verification to finish.

### Every release: tag → GitHub Release (+ Marketplace)

The [Release workflow](.github/workflows/publish.yml) runs when a version tag is pushed:

```bash
npm version patch          # or minor / major — updates package.json and creates the tag
git push --follow-tags
```

It tests and packages the extension, creates a **GitHub Release** with the `.vsix` and the matching
CHANGELOG section, and — when enabled — publishes to the Marketplace with **Trusted Publishing** (OIDC, no token).

Enable Marketplace publishing once:

1. Marketplace manage page → publisher **EmreY** → **Trusted Publishing** → **Create**:
   - Policy name: `Release workflow`
   - Repository owner: `EmreYildiz-hub`
   - Repository: `flutter-architect`
   - Workflow: `publish.yml`
   - Environment: *(empty)*
2. GitHub → repository **Settings → Secrets and variables → Actions → Variables** →
   **New repository variable** `MARKETPLACE_TRUSTED_PUBLISHING` = `true`.

`--skip-duplicate` makes the workflow succeed when that version was already uploaded by hand.

Optional — Open VSX (VSCodium, Cursor …): create a token at <https://open-vsx.org>, then
`npx ovsx publish flutter-architect-<version>.vsix -p <token>`.

Before every release: update `CHANGELOG.md`, bump the version, run the tests and package again.
