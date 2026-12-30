# Hopcart

[![Tests](https://github.com/SafiHZN/hopcart/actions/workflows/ci.yml/badge.svg)](https://github.com/SafiHZN/hopcart/actions/workflows/ci.yml)

Buy from online stores that don't ship to your country.

Hopcart is a free browser extension for Chrome and Microsoft Edge. It keeps one cart across stores, asks a few planning questions (ship home or to your package forwarder, combine packages or not, how each store's total compares with your duty-free limit), and fills the boring checkout boxes after you approve each value.

**It never clicks Pay, never places orders, and never touches card boxes.** You always pay and place the order yourself, with Google Pay, your card, or anything else the store offers.

- Website: https://safihzn.github.io/hopcart/
- Privacy policy: https://safihzn.github.io/hopcart/privacy.html
- Support: hopcart.support@gmail.com or [open an issue](https://github.com/SafiHZN/hopcart/issues)
- Download for manual install: see [Releases](../../releases)

## What Hopcart never does

- Click buttons, tick boxes, press keys or submit forms
- Place orders or pay, with Google Pay, cards or anything else
- Read or type card numbers, passwords, security codes or discount codes
- Look inside embedded frames, where payment boxes usually are
- Open or change pages by itself
- Send your name, email, phone or addresses to an AI
- Track you or send data to its makers. There is no Hopcart server.

## How that is enforced

- **The page scripts have no code to act.** `extension/content/formfill.js` and `extension/content/extract.js` contain no code to click, submit, press keys, tick boxes, navigate, or send data anywhere. Their only network request is the product reader's single read of a Shopify product's public data from the same store. `tools/safety-scan.mjs` parses every file on each build and fails the build if it finds such code. It's a safety net that catches mistakes and common tricks, not a proof, so the code is also reviewed by hand. The scan is tested too: `test/unit/safety-scan.test.mjs` plants each known kind of forbidden code and checks that the scan catches it.
- **Every fill is approved.** The side panel shows each box and the exact value first. Only ticked boxes are sent to the page, and the page script checks each box again right before typing. If a box changed into something else, such as a payment box, it is skipped.
- **Pages that react by themselves are handled honestly.** Some pages reload, save what's typed, or send their form when a box changes (for example, after you pick a country). Hopcart fills one box at a time. If the page starts sending the form or leaving, Hopcart stops, blocks the browser's form send when it can, and tells you what happened. It can't stop a page's own code from reading its boxes, just as when you type. It fills the country first and then shows you the boxes again, because they often change.
- **Hidden boxes are left alone.** Boxes Hopcart detects as hidden from people (trap boxes, called honeypots) are never filled: invisible, clipped, off-screen or shrunk to nothing. Detection can't catch every trick a page could use, so you also see every box and value before anything is typed.
- **Payment, password and code boxes are blocked** by autocomplete type (`cc-*`, passwords, one-time codes) and by label and name. Frames are never entered: scripts run in the top frame only.
- **No site access at install.** Hopcart asks for one site at a time, through the browser's own prompt, and can't even see which site you're on until you click its icon or allow that store.
- **The AI can only ask questions and look up forwarder prices.** Its questions can only pick from a fixed list of plan choices. A price check runs only when you press the button, sends countries, counts, rough weight and total value, and shows only forwarders backed by a page the AI service really opened or found. It never receives names, contact details or addresses, and everything it says is shown as plain text.
- **Tested in a real browser.** `test/e2e/run.mjs` loads the extension in Chrome, adds items from test stores, and fills test checkouts that record every click, key press and form submission. It passes only if there were none and the card boxes stayed empty. It also covers trap boxes and tricky real layouts, pages that send or leave by themselves, your own click during a fill, and checks that every web request stays on the test machine and that each panel screen passes automated accessibility checks (axe, WCAG 2.1 AA).

## Install by hand

1. Download `hopcart-manual.zip` from the latest [release](../../releases/latest) and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`) and turn on Developer mode.
3. Click **Load unpacked** and choose the `hopcart` folder.

## Develop

Needs Node 20 or later. The real-browser test and screenshots use Playwright's Chromium (`npx playwright install chromium`) or any Chrome for Testing / Chromium build set in `CHROME_PATH`. Regular Google Chrome won't load unpacked extensions from the command line.

```sh
npm install
npm test                  # unit tests, including the safety scan and its own tests
npm run lint              # code checks (unused code, misspelled names, risky patterns)
npm run build             # safety scan, then dist/: store packages, manual-install zip, test build
npm run e2e               # real-browser test of dist/hopcart-test (run the build first)
npm run screenshots       # store listing images from fictional demo stores (run the build first)
```

To release a new version, raise `version` in `extension/manifest.json`, update `.github/release-notes.md`, and push to `main`. The workflow tests and builds Hopcart, then publishes release `v<version>` with the download files, once per version.

## Layout

| Path | What it is |
|---|---|
| `extension/` | The extension: `manifest.json`, `background.js`, the side panel (`sidepanel.*`), logic in `lib/`, and the two page scripts in `content/` |
| `tools/` | Build, safety scan, icon and screenshot scripts |
| `test/` | Unit tests (jsdom), the real-browser test, test pages and demo stores |
| `store/` | Store listing text, images and manual-install instructions |
| `docs/` | The website and privacy policy (GitHub Pages) |
| `.github/` | Tests on every push; publishes a release when `main` has a new version |

## License

© 2026 Hopcart. All rights reserved. The code is public so anyone can check what the extension does.
