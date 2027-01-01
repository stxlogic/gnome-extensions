# Contributing to GNOME Shell extensions

Thanks for helping improve News Tracker, Stock Tracker, or Weather Tracker. Bug reports, documentation fixes, screenshots, and code changes are all welcome.

## Report a bug or suggest a feature

[Search existing issues](https://github.com/stxlogic/gnome-extensions/issues) first. If you find a match, add any new details there. Otherwise, [open an issue](https://github.com/stxlogic/gnome-extensions/issues/new).

For a bug, include the following details.

- The tracker name, Linux distribution, and output of `gnome-shell --version`.
- How you installed the tracker and whether you used desktop or panel mode.
- Steps to reproduce the problem, what you expected, and what happened instead.
- Any relevant error messages or a screenshot that shows the problem.

For a feature, describe what you're trying to do and how the change would help. For larger changes, such as a new tracker or data provider, start with an issue so we can discuss the design before you spend time coding.

**Everything you post here is public.** Use sample locations, watchlists, and feeds. Check screenshots, logs, and staged files for personal details, private URLs, and credentials before sharing them.

## Submit a change

For a small documentation fix, use the pencil icon on the file's GitHub page and follow the prompts to propose a change. Preview the Markdown before opening your pull request. You can skip the local setup and Shell tests.

### 1. Fork and clone

Click **Fork** on the [project page](https://github.com/stxlogic/gnome-extensions). A fork is your own copy on GitHub. Clone it locally, replacing `YOUR-USERNAME` with your GitHub username. This example uses a Weather Tracker fix.

```sh
git clone https://github.com/YOUR-USERNAME/gnome-extensions.git
cd gnome-extensions
git switch -c fix/weather-humidity
```

### 2. Make one focused change

Start with the README for [News](news-tracker/README.md), [Stocks](stock-tracker/README.md), or [Weather](weather-tracker/README.md). Each directory contains a standalone extension for GNOME Shell 50.

- Follow the surrounding JavaScript and JSDoc style. For a bug fix, add a test that reproduces the problem when practical.
- Keep Shell code in `extension.js` and preferences in `prefs.js`. Clean up timers, signals, requests, and UI elements when the extension is disabled.
- If you change network requests, update the [outbound API calls](README.md#outbound-api-calls) and explain what data leaves the device.

### 3. Test the affected tracker

From the repository root, run the relevant checks. News uses GJS. Stocks and Weather use Node.js.

```sh
gjs -m news-tracker/test-reader.js
node stock-tracker/test-stock.mjs
node weather-tracker/test-weather.mjs
```

For runtime changes, use a GNOME Shell 50 test session if available. The installer uses `glib-compile-schemas` and `gnome-extensions`. It validates the schema, rebuilds the ZIP, and **replaces your user’s installed copy**. Choose the directory you changed.

```sh
./install.sh weather-tracker
```

Sign out and back in, enable the tracker in **Extensions**, and repeat the steps from the issue. Check both desktop and panel mode. Disable and re-enable the tracker during a refresh and check for duplicate widgets or errors. For UI changes, also check keyboard navigation and light and dark appearances.

If you have [Shexli](https://pypi.org/project/shexli/) installed, check the rebuilt package and read any warnings.

```sh
shexli weather-tracker/weather-tracker@stxlogic.com.shell-extension.zip
```

### 4. Review and push your branch

Check which files changed. Stage only files related to your change, including the affected tracker's rebuilt ZIP for runtime changes. Adjust these example paths and the commit message to match your work.

```sh
git status --short
git add weather-tracker/extension.js weather-tracker/test-weather.mjs
git add weather-tracker/weather-tracker@stxlogic.com.shell-extension.zip
git diff --cached
git diff --cached --check
git commit -m "Keep the last valid humidity reading during partial updates"
git push -u origin HEAD
```

### 5. Open a pull request

On GitHub, choose **Compare & pull request**. Check that the base is `stxlogic/gnome-extensions` on `main` and the source is your fork's branch.

Explain the problem and your solution, link the issue if there is one, and list the checks you ran and anything you couldn't test. For visible changes, include a screenshot showing the result.

A maintainer can review the change, ask questions, or request edits. To address feedback, commit and push to the same branch. GitHub updates the existing pull request automatically.
