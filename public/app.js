
const socket = io();

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const syncBtn = document.getElementById("syncBtn");
const syncStatus = document.getElementById("syncStatus");
const message = document.getElementById("message");

const addressInput = document.getElementById("addressInput");
const goBtn = document.getElementById("goBtn");
const backBtn = document.getElementById("backBtn");
const forwardBtn = document.getElementById("forwardBtn");
const reloadBtn = document.getElementById("reloadBtn");
const navigationMessage = document.getElementById("navigationMessage");

let syncEnabled = true;

// Update account cards
function updateDashboard(browsers) {
    browsers.forEach(browser => {
        const account = document.getElementById(
            `account-${browser.id}`
        );

        if (!account) return;

        account.querySelector(".status").textContent =
            browser.status;

        account.querySelector(".role").textContent =
            browser.role;

        account.classList.toggle(
            "running",
            browser.status === "Running"
        );
    });
}

// Send a request to the server
async function sendRequest(url, body = null) {
    const options = {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        }
    };

    if (body !== null) {
        options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);
    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.error || "Operation failed.");
    }

    return result;
}

// Start or stop one account
async function controlAccount(id, action) {
    message.textContent = `Processing Account ${id}...`;

    try {
        const result = await sendRequest(
            `/api/browsers/${id}/${action}`
        );

        updateDashboard(result.browsers);

        message.textContent = action === "start"
            ? `Account ${id} started successfully.`
            : `Account ${id} stopped successfully.`;

    } catch (error) {
        message.textContent = error.message;
    }
}

// Individual Start buttons
document.querySelectorAll(".start-account").forEach(button => {
    button.addEventListener("click", () => {
        controlAccount(button.dataset.id, "start");
    });
});

// Individual Stop buttons
document.querySelectorAll(".stop-account").forEach(button => {
    button.addEventListener("click", () => {
        controlAccount(button.dataset.id, "stop");
    });
});

// Start all browsers
startBtn.addEventListener("click", async () => {
    message.textContent = "Launching all browsers...";
    startBtn.disabled = true;

    try {
        const result = await sendRequest("/api/browsers/start");

        updateDashboard(result.browsers);
        message.textContent = "All browsers launched successfully.";

    } catch (error) {
        message.textContent = error.message;
    } finally {
        startBtn.disabled = false;
    }
});

// Stop all browsers
stopBtn.addEventListener("click", async () => {
    message.textContent = "Stopping all browsers...";
    stopBtn.disabled = true;

    try {
        const result = await sendRequest("/api/browsers/stop");

        updateDashboard(result.browsers);
        message.textContent = "All browsers stopped.";

    } catch (error) {
        message.textContent = error.message;
    } finally {
        stopBtn.disabled = false;
    }
});

// Navigate all running browsers
async function navigateToWebsite() {
    const url = addressInput.value.trim();

    if (!url) {
        navigationMessage.textContent = "Enter a website address first.";
        return;
    }

    goBtn.disabled = true;
    navigationMessage.textContent = "Opening website in running accounts...";

    try {
        const result = await sendRequest(
            "/api/browsers/navigate",
            { url }
        );

        const successful = result.results.filter(item => item.success).length;
        const failed = result.results.length - successful;

        navigationMessage.textContent =
            `${successful} account(s) navigated successfully.` +
            (failed ? ` ${failed} account(s) failed.` : "");

    } catch (error) {
        navigationMessage.textContent = error.message;
    } finally {
        goBtn.disabled = false;
    }
}

goBtn.addEventListener("click", navigateToWebsite);

addressInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
        navigateToWebsite();
    }
});

// Back, Forward and Refresh
async function navigationAction(action) {
    navigationMessage.textContent = `Performing ${action}...`;

    try {
        const result = await sendRequest(
            `/api/browsers/navigation/${action}`
        );

        const successful = result.results.filter(item => item.success).length;

        navigationMessage.textContent =
            `${action} completed for ${successful} account(s).`;

    } catch (error) {
        navigationMessage.textContent = error.message;
    }
}

backBtn.addEventListener("click", () => navigationAction("back"));
forwardBtn.addEventListener("click", () => navigationAction("forward"));
reloadBtn.addEventListener("click", () => navigationAction("reload"));

// Enable or disable synchronization
syncBtn.addEventListener("click", async () => {
    syncBtn.disabled = true;

    try {
        const result = await sendRequest("/api/sync", {
            enabled: !syncEnabled
        });

        syncEnabled = result.synchronization;

        syncBtn.textContent = syncEnabled
            ? "Turn Sync OFF"
            : "Turn Sync ON";

        syncStatus.textContent = syncEnabled
            ? "Synchronization: ON"
            : "Synchronization: OFF";

        message.textContent = "Synchronization setting updated.";

    } catch (error) {
        message.textContent = error.message;
    } finally {
        syncBtn.disabled = false;
    }
});

// Receive live browser status updates
socket.on("browser-status", updateDashboard);

// Load account status when dashboard opens
async function loadStatus() {
    try {
        const response = await fetch("/api/browsers");
        const browsers = await response.json();

        updateDashboard(browsers);

    } catch (error) {
        message.textContent = "Could not load browser statuses.";
    }
}

loadStatus();
