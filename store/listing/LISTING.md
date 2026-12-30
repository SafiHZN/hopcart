# Hopcart: store listing kit (Chrome Web Store + Microsoft Edge Add-ons)

Everything to paste into the two stores' forms. Same text for both unless noted.

## Basics

- **Name:** Hopcart: Cross-Border Shopping Helper (comes from the package)
- **Summary / short description (from the package, 120 characters):** One cart for stores that don't ship to you. Plans the route and fills addresses you approve. Never clicks Pay or orders.
- **Category:** Shopping
- **Language:** English
- **Price:** Free
- **Package to upload:** Chrome: `hopcart-1.0.0-chrome.zip` · Edge: `hopcart-1.0.0-edge.zip`
- **Website / homepage:** https://safihzn.github.io/hopcart/
- **Privacy policy URL:** https://safihzn.github.io/hopcart/privacy.html
- **Support email:** hopcart.support@gmail.com
- **Support site (Chrome "Support URL" / Edge "Support contact"):** https://github.com/SafiHZN/hopcart/issues

## Detailed description

Hopcart helps you buy from online stores that don't ship to your country, usually through a package forwarder (a service that gives you an address in the store's country and sends the package on to you).

It does three things, and only when you press its buttons:

1. ONE LIST ACROSS STORES
On any product page, press "Add item". Hopcart reads the name, price and the size or colour you picked, then shows them to you to check before anything is saved. Items from different stores stay together in one list, with a total for each store.

2. A QUICK SHIPPING PLAN
Hopcart asks a few multiple-choice questions: does the store ship to you or do you need your forwarder, which billing address to offer, whether to combine packages, and how each store's total compares with your country's duty-free limit (which you enter). It works with simple rules on your computer. For smarter questions you can turn on an AI: your browser's built-in on-device AI, Google Gemini with your own key (it has a free tier), or Anthropic Claude with your own key. If a store doesn't ship to you, Hopcart compares package forwarders in the same place (US to Israel so far) and you add the address there. The AI only suggests questions and, with your own Gemini or Claude key, checks live forwarder prices when you ask. It never sees your name, contact details or addresses.

3. CHECKOUT BOXES FILLED AFTER YOU APPROVE THEM
On a store's checkout page, press "Fill details on this page". Hopcart lists every box it found and exactly what it would type: name, email, phone and the right address (your home or your forwarder's, including your suite number). Only the boxes you tick are filled, and they get a green outline so you can check them.

Then it's your turn: you choose shipping, pay with Google Pay or your card, and place the order yourself.

WHAT HOPCART NEVER DOES
• Click buttons, tick boxes, press keys or submit forms
• Place orders or pay, with Google Pay, cards or anything else
• Read or type card numbers, passwords, security codes or discount codes
• Look inside embedded frames, where payment boxes usually are
• Open or change pages by itself
• Send your name, email, phone or addresses to an AI
• Track you or send data to its makers. There is no Hopcart server.

YOU STAY IN CONTROL
• Hopcart can't see any website until you click its icon there or allow that store. Your browser asks you for each store, and you can remove access anytime in Settings.
• Everything is stored in your browser, on your computer. "Delete everything" removes it all.
• The Activity tab lists everything Hopcart did, such as "Filled 9 boxes on store.com (Email, Address, City…). Hopcart didn't click or submit anything."
• Some pages react by themselves when a box changes (reloading, or saving what's typed). Hopcart types one box at a time, stops if the page starts sending the form or leaving, and tells you.

Hopcart is free. It isn't affiliated with any store, forwarder or payment provider.

## Images

| Store field | File | Size |
|---|---|---|
| Screenshots (up to 5) | `screenshot-1.png` … `screenshot-5.png` | 1280×800 |
| Small promo tile | `promo-small.png` | 440×280 |
| Marquee / large promo tile (optional) | `promo-marquee.png` | 1400×560 |
| Edge store logo | `edge-logo-300.png` | 300×300 |
| Icon | in the package (`icons/icon128.png`) | 128×128 |

## Chrome Web Store: Privacy practices tab

**Single purpose:**
Hopcart helps shoppers buy from online stores that don't ship to their country. It keeps one list of items across stores, asks planning questions about shipping and customs, and fills contact and address boxes on checkout pages after the user approves each value. It never clicks, submits or pays.

**Permission justifications:**

- **storage:** Saves the user's item list, plan, addresses, settings and activity log in chrome.storage.local on their own computer. Nothing is sent to the developer.
- **sidePanel:** Hopcart's whole interface is in the browser side panel, so it stays open while the user browses stores.
- **activeTab:** When the user clicks the Hopcart icon (or its right-click menu item) on a store page, Hopcart can read that one tab to add the product to the list, without needing access to the site in advance.
- **scripting:** Only when the user presses a Hopcart button, Hopcart injects one of two packaged scripts into the current tab's top frame. One reads product details (name, price, chosen size). The other reads the checkout's contact and address boxes and types only the values the user ticked. Neither clicks, submits, presses keys, or touches payment, password or discount boxes.
- **contextMenus:** Adds "Add this item to Hopcart" to the right-click menu on web pages.
- **Host permissions (optional_host_permissions: https://\*/\*):** Not granted at install. Requested one site at a time, only after the user presses "Allow on [store]" and confirms the browser's prompt: for a store, so Hopcart can help on its product and checkout pages; and for the AI service the user chooses (generativelanguage.googleapis.com or api.anthropic.com). Users can remove each site in Settings.
- **Remote code:** No, I am not using remote code. All code is in the package. Network requests to the AI service the user chooses carry data only, never code.

**Data usage: tick these types**

- **Personally identifiable information.** Name, email, phone and addresses the user types into Settings. Stored only on their computer and used only to fill checkout boxes they approve. Never sent to the developer or to an AI.
- **Web history.** Only the links of products the user adds, and the store and time of things done with Hopcart (the Activity tab). Hopcart never records other pages. Google counts web addresses a user interacts with as browsing activity, so tick this. If the user turns on an online AI, the stores' web addresses (not product links) are sent to that provider when they press "Ask AI".
- **Website content.** Product names, options and prices from pages the user adds. Stored on their computer. If the user turns on an online AI, these are sent to that provider when they press "Ask AI". A live forwarder price check sends only counts, a rough weight, the total value and the two countries.
- **Authentication information.** The user's own AI API key (optional). Stored on their computer and sent only to that AI provider.

Leave "I do not collect any user data" unticked. Google counts data that stays on the user's computer.

**Certify all three:**
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

## Microsoft Edge Add-ons: notes

- **Description:** use the detailed description above.
- **Search terms (up to 7):** forwarder, international shipping, shopping cart, checkout autofill, customs, package forwarding, cross-border
- **Logo:** `edge-logo-300.png`. **Small tile:** `promo-small.png`. **Screenshots:** the five 1280×800 files.
- **Notes for certification:** Hopcart requests site access at runtime only (optional_host_permissions) and injects scripts only after a user click. To test it, open any product page and click the Hopcart icon, then press "+ Add item from this page". On a checkout page, open the Checkout tab and press "Fill details on this page". Hopcart shows a preview and fills only the ticked boxes. It never submits forms or pays.

## Notes for the Chrome review team (optional field)

Same as the Edge certification notes above. No account or test login is needed: all features work on any public store page. Rule-based questions work with AI turned off (the default).
