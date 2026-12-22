// Hopcart background worker. It only opens the side panel when you click the
// Hopcart icon or the "Add this item to Hopcart" menu, and remembers which tab
// you clicked on so the panel can work with that page. It never reads pages,
// never fills anything and makes no network requests.

const MENU_ID = 'hopcart-add-item';
const CAN_OPEN = typeof chrome.sidePanel?.open === 'function';

function setUp() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: 'Add this item to Hopcart',
      contexts: ['page', 'image', 'link'],
      documentUrlPatterns: ['https://*/*'],
    });
  });
  // Where the browser can open the panel from code, Hopcart handles the icon
  // click itself (below), so the panel opens AND the browser grants temporary
  // access to the tab you clicked on. Otherwise the icon opens the panel directly.
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: !CAN_OPEN })?.catch?.(() => {});
}

chrome.runtime.onInstalled.addListener(setUp);
chrome.runtime.onStartup.addListener(setUp);

function remember(tab, intent) {
  let origin = null;
  try {
    const u = new URL(tab.url || '');
    if (u.protocol === 'https:' || u.protocol === 'http:') origin = u.origin;
  } catch {
    /* not a web page */
  }
  chrome.storage.session.set({ invoked: { tabId: tab.id, windowId: tab.windowId, origin, intent, at: Date.now() } }).catch(() => {});
}

chrome.action.onClicked.addListener((tab) => {
  // Must be called right away, while the browser still counts this as your click.
  if (CAN_OPEN) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  remember(tab, 'open');
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab) return;
  if (CAN_OPEN) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  remember(tab, 'add');
});
