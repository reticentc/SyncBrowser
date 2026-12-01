
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const {
    registerAccount,
    unregisterAccount,
    getMasterId,
    getAccountStatus,
    isAccountRunning
} = require("../core/accounts/accountRegistry");

const { normalizeSyncAction } = require("../core/synchronization/syncProtocol");

const { createSession, endSession } = require("../core/sessions/sessionManager");

const browsers = [];

let syncing = true;
let shuttingDown = false;
let syncQueue = Promise.resolve();

const PROFILE_ROOT =
    process.env.SYNCBROWSER_PROFILE_DIR ||
    path.join(__dirname, "..", "profiles");

const TEST_ORIGIN = "http://127.0.0.1:3000";

// --------------------------------------------------
// URL HELPERS
// --------------------------------------------------

function normalizeUrl(address) {
    let url = String(address || "").trim();

    if (!url) throw new Error("Enter a website address.");

    if (!/^https?:\/\//i.test(url)) {
        url = `https://${url}`;
    }

    let parsed;

    try {
        parsed = new URL(url);
    } catch {
        throw new Error("Enter a valid website address.");
    }

    if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("Only HTTP and HTTPS websites are supported.");
    }

    return parsed.href;
}

function isTestingPage(page) {
    try {
        return new URL(page.url()).origin === TEST_ORIGIN;
    } catch {
        return false;
    }
}

// --------------------------------------------------
// MASTER / FOLLOWER VISUAL IDENTIFICATION
// --------------------------------------------------

async function installRoleBadge(browser, page) {
    if (!page || page.isClosed()) return;

    const isMaster = browser.id === getMasterId();

    try {
        await page.evaluate(({ id, isMaster }) => {
            window.__syncBrowserRoleInfo = {
                id,
                isMaster
            };

            function renderBadge() {
                if (!document.body) return;

                const role = window.__syncBrowserRoleInfo;

                if (!role) return;

                let badge = document.getElementById(
                    "syncbrowser-role-label"
                );

                if (!badge) {
                    badge = document.createElement("div");
                    badge.id = "syncbrowser-role-label";
                    document.body.appendChild(badge);
                }

                const label = role.isMaster
                    ? `★ MASTER — Browser ${role.id}`
                    : `FOLLOWER — Browser ${role.id}`;

                // Avoid repeatedly changing text when the observer fires.
                // Replacing text creates another childList mutation.
                if (badge.textContent !== label) {
                    badge.textContent = label;
                }

                badge.style.cssText = `
                    position: fixed !important;
                    top: 0 !important;
                    right: 0 !important;
                    z-index: 2147483647 !important;
                    padding: 12px 20px !important;
                    background: ${role.isMaster ? "#16a34a" : "#2563eb"} !important;
                    color: #ffffff !important;
                    font-family: Arial, sans-serif !important;
                    font-size: 14px !important;
                    font-weight: bold !important;
                    border-radius: 0 0 0 12px !important;
                    box-shadow: 0 3px 12px rgba(0,0,0,.35) !important;
                    pointer-events: none !important;
                    display: block !important;
                `;
            }

            renderBadge();

            if (!window.__syncBrowserBadgeObserver) {
                window.__syncBrowserBadgeObserver =
                    new MutationObserver(renderBadge);

                window.__syncBrowserBadgeObserver.observe(
                    document.documentElement,
                    {
                        childList: true,
                        subtree: true
                    }
                );
            }
        }, {
            id: browser.id,
            isMaster
        });
    } catch (error) {
        console.error(
            `Could not update Browser ${browser.id} label:`,
            error.message
        );
    }
}

async function updateBrowserLabels() {
    for (const browser of browsers) {
        for (const page of browser.tabs) {
            if (!page || page.isClosed()) continue;

            await installRoleBadge(browser, page);
        }
    }
}

// --------------------------------------------------
// ACTION SYNCHRONIZATION
// --------------------------------------------------

async function replicateAction(action, masterPage, masterId) {
    if (!syncing) return;

    if (getMasterId() !== masterId) return;

    if (!masterPage || masterPage.isClosed()) return;



    const safeAction = normalizeSyncAction(action);

    if (!safeAction) return;

    const followers = browsers.filter(browser => {
        return browser.id !== masterId;
    });

    const results = await Promise.all(
        followers.map(async browser => {
            const page = browser.page;

            if (!page || page.isClosed()) {
                return {
                    account: browser.id,
                    success: false,
                    error: "No active page"
                };
            }


            try {
                if (safeAction.type === "input") {
                    await page.evaluate(({ selector, value }) => {
                        const element = document.querySelector(selector);

                        if (!element) {
                            throw new Error("Input element not found");
                        }

                        if (
                            element.type === "password" ||
                            element.type === "hidden"
                        ) return;

                        element.value = value;

                        element.dispatchEvent(
                            new Event("input", { bubbles: true })
                        );
                    }, safeAction);
                }

                if (safeAction.type === "click") {
                    await page.locator(safeAction.selector).first().click({
                        timeout: 5000
                    });
                }

                if (safeAction.type === "change") {
                    await page.evaluate(({ selector, control, value }) => {
                        const element = document.querySelector(selector);

                        if (!element) {
                            throw new Error("Control not found");
                        }

                        if (control === "checkbox" || control === "radio") {
                            element.checked = value;
                        }

                        if (control === "select") {
                            element.value = value;
                        }

                        element.dispatchEvent(
                            new Event("input", { bubbles: true })
                        );

                        element.dispatchEvent(
                            new Event("change", { bubbles: true })
                        );
                    }, safeAction);
                }

                if (safeAction.type === "scroll") {
                    await page.evaluate(({ x, y }) => {
                        window.scrollTo(x, y);
                    }, safeAction);
                }

                return {
                    account: browser.id,
                    success: true
                };

            } catch (error) {
                console.error(
                    `Synchronization failed for Browser ${browser.id}:`,
                    error.message
                );

                return {
                    account: browser.id,
                    success: false,
                    error: error.message
                };
            }
        })
    );

    const failures = results.filter(result => !result.success);

    if (failures.length > 0) {
        console.log("Synchronization results:", failures);
    }
}

// Queue actions to preserve their order.
function enqueueSyncAction(action, masterPage, masterId) {
    syncQueue = syncQueue
        .then(() => replicateAction(action, masterPage, masterId))
        .catch(error => {
            console.error("Synchronization queue error:", error.message);
        });

    return syncQueue;
}

// --------------------------------------------------
// MASTER ACTION DETECTION
// --------------------------------------------------

async function installMasterSync(browser, page = browser.page) {
    if (!page || page.isClosed()) return;

    if (browser.page !== page) return;

    if (getMasterId() !== browser.id) return;



    if (!browser.syncBindings.has(page)) {
        // Mark the page before awaiting exposeFunction so simultaneous
        // domcontentloaded/manual setup calls cannot expose it twice.
        browser.syncBindings.add(page);

        try {
            await page.exposeFunction("syncToOthers", async action => {
                if (getMasterId() !== browser.id) return;

                if (browser.page !== page) return;

                if (page.isClosed()) return;

                return enqueueSyncAction(
                    action,
                    page,
                    browser.id
                );
            });
        } catch (error) {
            browser.syncBindings.delete(page);
            throw error;
        }
    }

    await page.evaluate(() => {
        if (window.__syncBrowserListenersInstalled) return;

        window.__syncBrowserListenersInstalled = true;

        function getSelector(element) {
            if (!element || !element.tagName) return null;

            if (element.id) {
                return `#${CSS.escape(element.id)}`;
            }

            for (const attribute of [
                "data-testid",
                "name",
                "aria-label",
                "placeholder"
            ]) {
                const value = element.getAttribute(attribute);

                if (!value) continue;

                const selector =
                    `${element.tagName.toLowerCase()}[${attribute}="${CSS.escape(value)}"]`;

                try {
                    if (document.querySelectorAll(selector).length === 1) {
                        return selector;
                    }
                } catch {}
            }

            const parts = [];
            let current = element;

            while (
                current &&
                current.nodeType === Node.ELEMENT_NODE &&
                current !== document.documentElement
            ) {
                let part = current.tagName.toLowerCase();

                if (current.id) {
                    parts.unshift(`#${CSS.escape(current.id)}`);
                    break;
                }

                const parent = current.parentElement;

                if (parent) {
                    const siblings = Array.from(parent.children).filter(
                        child => child.tagName === current.tagName
                    );

                    if (siblings.length > 1) {
                        part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
                    }
                }

                parts.unshift(part);

                const selector = parts.join(" > ");

                try {
                    if (document.querySelectorAll(selector).length === 1) {
                        return selector;
                    }
                } catch {}

                current = parent;
            }

            return parts.join(" > ") || null;
        }

        function isSensitiveInput(element) {
            const type = (element.type || "").toLowerCase();

            const autocomplete = (
                element.getAttribute("autocomplete") || ""
            ).toLowerCase();

            return (
                ["password", "hidden", "file"].includes(type) ||
                autocomplete.includes("password") ||
                autocomplete.includes("one-time-code")
            );
        }

        // INPUT DETECTION
        document.addEventListener("input", event => {
            const element = event.target;

            if (!element.matches("input, textarea")) return;
            if (isSensitiveInput(element)) return;

            if (["checkbox", "radio"].includes(element.type)) return;

            const selector = getSelector(element);

            if (!selector) return;

            window.syncToOthers({
                type: "input",
                selector,
                value: element.value
            });
        }, true);

        // CHANGE DETECTION
        document.addEventListener("change", event => {
            const element = event.target;

            if (!element.matches("select, input")) return;
            if (isSensitiveInput(element)) return;

            let control;

            if (element.tagName === "SELECT") {
                control = "select";
            } else if (element.type === "checkbox") {
                control = "checkbox";
            } else if (element.type === "radio") {
                control = "radio";
            } else {
                return;
            }

            const selector = getSelector(element);

            if (!selector) return;

            window.syncToOthers({
                type: "change",
                selector,
                control,
                value: control === "select"
                    ? element.value
                    : element.checked
            });
        }, true);

        // CLICK DETECTION
        document.addEventListener("click", event => {
            const element = event.target.closest(
                "button, a, [role='button']"
            );

            if (!element) return;

            const selector = getSelector(element);

            if (!selector) return;

            window.syncToOthers({
                type: "click",
                selector
            });
        }, true);

        // SCROLL DETECTION
        let scrollTimer;

        window.addEventListener("scroll", () => {
            clearTimeout(scrollTimer);

            scrollTimer = setTimeout(() => {
                window.syncToOthers({
                    type: "scroll",
                    x: window.scrollX,
                    y: window.scrollY
                });
            }, 100);
        });
    });
}

// --------------------------------------------------
// PAGE TRACKING AND NAVIGATION RECOVERY
// --------------------------------------------------
// --------------------------------------------------
// EXTERNAL WEBSITE NAVIGATION SYNCHRONIZATION
// --------------------------------------------------

async function synchronizeMasterNavigation(browser, page, url) {
    if (!syncing) return;
    if (getMasterId() !== browser.id) return;
    if (browser.page !== page) return;

    let parsed;

    try {
        parsed = new URL(url);
    } catch {
        return;
    }

    if (!["http:", "https:"].includes(parsed.protocol)) return;

    const followers = browsers.filter(
        item => item.id !== browser.id
    );

    await Promise.all(
        followers.map(async follower => {
            if (!follower.page || follower.page.isClosed()) return;

            if (follower.page.url() === url) return;

            try {
                await follower.page.goto(url, {
                    waitUntil: "domcontentloaded",
                    timeout: 30000
                });

                console.log(
                    `Browser ${follower.id} followed navigation to ${url}`
                );

            } catch (error) {
                console.error(
                    `Navigation sync failed for Browser ${follower.id}:`,
                    error.message
                );
            }
        })
    );
}
async function handlePageReady(browser, page) {
    if (!page || page.isClosed()) return;

    // Keep the correct active page reference.
    if (!browser.page || browser.page.isClosed()) {
        browser.page = page;
    }

    // Refresh the visible role badge after navigation.
    await installRoleBadge(browser, page);

    // Reinstall action detection after a Master page reloads.
    if (
        getMasterId() === browser.id &&
        browser.page === page
    ) {
        try {
            await installMasterSync(browser, page);
        } catch (error) {
            console.error(
                `Could not restore synchronization for Browser ${browser.id}:`,
                error.message
            );
        }
    }
}

function monitorPage(browser, page) {
    page.on("domcontentloaded", () => {
        handlePageReady(browser, page).catch(error => {
            console.error(error.message);
        });
    });
page.on("framenavigated", frame => {
    if (frame !== page.mainFrame()) return;
    if (getMasterId() !== browser.id) return;
    if (browser.page !== page) return;

    synchronizeMasterNavigation(
        browser,
        page,
        page.url()
    ).catch(error => {
        console.error("Navigation synchronization error:", error.message);
    });
});
    page.on("close", () => {
        browser.tabs = browser.tabs.filter(tab => tab !== page);

        if (browser.page === page) {
            browser.page =
                browser.tabs.find(tab => !tab.isClosed()) || null;

            if (
                browser.page &&
                getMasterId() === browser.id
            ) {
                handlePageReady(browser, browser.page).catch(error => {
                    console.error(error.message);
                });
            }
        }

        if (!shuttingDown && browser.tabs.length === 0) {
            handleBrowserClosed(browser.id).catch(error => {
                console.error(error.message);
            });
        }
    });
}

// --------------------------------------------------
// BROWSER CLOSURE AND MASTER TRANSFER
// --------------------------------------------------

async function handleBrowserClosed(id) {
    const index = browsers.findIndex(browser => browser.id === id);

    if (index === -1) return;

    browsers.splice(index, 1);

    endSession(id);
    unregisterAccount(id);

    console.log(`Browser ${id} closed.`);

    const newMasterId = getMasterId();

    if (newMasterId !== null) {
        const newMaster = browsers.find(
            browser => browser.id === newMasterId
        );

        if (newMaster) {
            if (
                !newMaster.page ||
                newMaster.page.isClosed()
            ) {
                newMaster.page =
                    newMaster.tabs.find(tab => !tab.isClosed()) || null;
            }

            if (newMaster.page) {
                await handlePageReady(newMaster, newMaster.page);
            }
        }
    }

    await updateBrowserLabels();

    console.log(
        newMasterId === null
            ? "No active Master browser."
            : `Browser ${newMasterId} is now the Master.`
    );
}

function monitorContext(browser) {
    browser.context.on("close", () => {
        if (!shuttingDown) {
            handleBrowserClosed(browser.id).catch(error => {
                console.error(error.message);
            });
        }
    });
}

// --------------------------------------------------
// START BROWSER
// --------------------------------------------------

async function startBrowser(id) {
    if (!Number.isInteger(id) || id < 1 || id > 5) {
        throw new Error("Account ID must be between 1 and 5.");
    }

    if (isAccountRunning(id)) {
        return getBrowserStatus();
    }

    const profilePath = path.join(
        PROFILE_ROOT,
        `account${id}`
    );

    fs.mkdirSync(profilePath, { recursive: true });

    let context;
    let accountRegistered = false;
    let sessionCreated = false;

    try {
        context = await chromium.launchPersistentContext(profilePath, {
            headless: false,
            viewport: {
                width: 1200,
                height: 800
            }
        });

        await context.addInitScript(accountId => {
            if (window.location.origin === "http://127.0.0.1:3000") {
                window.__syncBrowserAccountId = accountId;
            }
        }, id);

        const page = context.pages()[0] || await context.newPage();

        const browser = {
            id,
            context,
            page,
            tabs: [page],
            syncBindings: new WeakSet()
        };

        browsers.push(browser);

        registerAccount(id);
        accountRegistered = true;

        createSession(id, "desktop");
        sessionCreated = true;

        monitorPage(browser, page);
        monitorContext(browser);

        await page.goto(TEST_ORIGIN + "/lab.html", {
            waitUntil: "domcontentloaded",
            timeout: 30000
        });

        await handlePageReady(browser, page);
        await updateBrowserLabels();

        console.log(
            `Browser ${id} launched. Master: ${getMasterId()}`
        );

        return getBrowserStatus();

    } catch (error) {
        const index = browsers.findIndex(
            browser => browser.id === id
        );

        if (index !== -1) {
            browsers.splice(index, 1);
        }

        if (sessionCreated) endSession(id);
        if (accountRegistered) unregisterAccount(id);

        if (context) {
            await context.close().catch(() => {});
        }

        throw error;
    }
}

async function launchBrowsers() {
    console.log("Starting all five browser accounts...");

    for (let id = 1; id <= 5; id++) {
        console.log(`Starting Browser ${id}...`);

        try {
            await startBrowser(id);
            console.log(`Browser ${id} startup completed.`);
        } catch (error) {
            console.error(`Browser ${id} failed to start:`, error.message);
            throw error;
        }
    }

    await updateBrowserLabels();

    console.log("All five browser accounts started.");

    return getBrowserStatus();
}

// --------------------------------------------------
// STOP BROWSER
// --------------------------------------------------

async function stopBrowser(id) {
    const index = browsers.findIndex(
        browser => browser.id === id
    );

    if (index === -1) return getBrowserStatus();

    const browser = browsers[index];

    browsers.splice(index, 1);

    endSession(id);
    unregisterAccount(id);

    await browser.context.close().catch(error => {
        console.error(error.message);
    });

    const newMasterId = getMasterId();

    if (newMasterId !== null) {
        const newMaster = browsers.find(
            item => item.id === newMasterId
        );

        if (newMaster) {
            newMaster.page =
                newMaster.tabs.find(tab => !tab.isClosed()) || null;

            if (newMaster.page) {
                await handlePageReady(newMaster, newMaster.page);
            }
        }
    }

    await updateBrowserLabels();

    console.log(`Browser ${id} stopped.`);

    return getBrowserStatus();
}

async function stopBrowsers() {
    shuttingDown = true;

    for (const browser of [...browsers]) {
        endSession(browser.id);
        unregisterAccount(browser.id);

        await browser.context.close().catch(error => {
            console.error(error.message);
        });
    }

    browsers.length = 0;
    shuttingDown = false;

    console.log("All browsers stopped.");

    return getBrowserStatus();
}

// --------------------------------------------------
// TAB MANAGEMENT
// --------------------------------------------------

async function createTab(address = "") {
    if (browsers.length === 0) {
        throw new Error("Start at least one browser account first.");
    }

    const url = address.trim()
        ? normalizeUrl(address)
        : "about:blank";

    const results = await Promise.all(
        browsers.map(async browser => {
            try {
                const page = await browser.context.newPage();

                browser.tabs.push(page);
                browser.page = page;

                monitorPage(browser, page);

                if (url !== "about:blank") {
                    await page.goto(url, {
                        waitUntil: "domcontentloaded",
                        timeout: 30000
                    });
                }

                await handlePageReady(browser, page);

                return {
                    account: browser.id,
                    success: true,
                    tabCount: browser.tabs.length
                };

            } catch (error) {
                return {
                    account: browser.id,
                    success: false,
                    error: error.message
                };
            }
        })
    );

    await updateBrowserLabels();

    return results;
}

async function switchTab(index) {
    if (!Number.isInteger(index) || index < 0) {
        throw new Error("Invalid tab number.");
    }

    const results = await Promise.all(
        browsers.map(async browser => {
            const page = browser.tabs[index];

            if (!page || page.isClosed()) {
                return {
                    account: browser.id,
                    success: false,
                    error: "That tab does not exist."
                };
            }

            browser.page = page;

            try {
                await page.bringToFront();

                await handlePageReady(browser, page);

                return {
                    account: browser.id,
                    success: true
                };

            } catch (error) {
                return {
                    account: browser.id,
                    success: false,
                    error: error.message
                };
            }
        })
    );

    await updateBrowserLabels();

    return results;
}

async function closeTab(index) {
    if (!Number.isInteger(index) || index < 0) {
        throw new Error("Invalid tab number.");
    }

    return Promise.all(
        browsers.map(async browser => {
            if (browser.tabs.length <= 1) {
                return {
                    account: browser.id,
                    success: false,
                    error: "At least one tab must remain open."
                };
            }

            const page = browser.tabs[index];

            if (!page) {
                return {
                    account: browser.id,
                    success: false,
                    error: "That tab does not exist."
                };
            }

            const wasActive = browser.page === page;

            browser.tabs = browser.tabs.filter(
                tab => tab !== page
            );

            try {
                await page.close();

                if (wasActive) {
                    const nextIndex = Math.min(
                        index,
                        browser.tabs.length - 1
                    );

                    browser.page = browser.tabs[nextIndex];

                    await browser.page.bringToFront();
                    await handlePageReady(browser, browser.page);
                }

                return {
                    account: browser.id,
                    success: true,
                    tabCount: browser.tabs.length
                };

            } catch (error) {
                return {
                    account: browser.id,
                    success: false,
                    error: error.message
                };
            }
        })
    );
}

function getTabStatus() {
    return browsers.map(browser => ({
        account: browser.id,
        tabCount: browser.tabs.length,
        activeTab: browser.tabs.indexOf(browser.page) + 1
    }));
}

// --------------------------------------------------
// NAVIGATION CONTROLS
// --------------------------------------------------

async function navigateBrowsers(address) {
    const url = normalizeUrl(address);

    if (browsers.length === 0) {
        throw new Error("Start at least one browser account first.");
    }

    return Promise.all(
        browsers.map(async browser => {
            if (!browser.page || browser.page.isClosed()) {
                return {
                    id: browser.id,
                    success: false,
                    error: "No active page"
                };
            }

            try {
                await browser.page.goto(url, {
                    waitUntil: "domcontentloaded",
                    timeout: 30000
                });

                await handlePageReady(browser, browser.page);

                return {
                    id: browser.id,
                    success: true,
                    url: browser.page.url()
                };

            } catch (error) {
                return {
                    id: browser.id,
                    success: false,
                    error: error.message
                };
            }
        })
    );
}

async function controlBrowserPages(action) {
    if (browsers.length === 0) {
        throw new Error("No browser accounts are running.");
    }

    if (!["back", "forward", "reload"].includes(action)) {
        throw new Error("Unsupported browser action.");
    }

    return Promise.all(
        browsers.map(async browser => {
            try {
                if (action === "back") {
                    await browser.page.goBack({
                        waitUntil: "domcontentloaded",
                        timeout: 15000
                    });
                }

                if (action === "forward") {
                    await browser.page.goForward({
                        waitUntil: "domcontentloaded",
                        timeout: 15000
                    });
                }

                if (action === "reload") {
                    await browser.page.reload({
                        waitUntil: "domcontentloaded",
                        timeout: 30000
                    });
                }

                await handlePageReady(browser, browser.page);

                return {
                    id: browser.id,
                    success: true
                };

            } catch (error) {
                return {
                    id: browser.id,
                    success: false,
                    error: error.message
                };
            }
        })
    );
}

// --------------------------------------------------
// SETTINGS AND STATUS
// --------------------------------------------------

function setSynchronization(enabled) {
    syncing = Boolean(enabled);

    console.log(
        `Synchronization ${syncing ? "enabled" : "disabled"}.`
    );

    return syncing;
}

function getBrowserStatus() {
    return getAccountStatus();
}

// --------------------------------------------------
// EXPORTS
// --------------------------------------------------

module.exports = {
    startBrowser,
    stopBrowser,
    launchBrowsers,
    stopBrowsers,
    getBrowserStatus,
    setSynchronization,
    navigateBrowsers,
    controlBrowserPages,
    createTab,
    switchTab,
    closeTab,
    getTabStatus
};
