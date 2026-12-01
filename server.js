
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const {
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
} = require("./browser/manager");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Local demonstration form submission records
const testSubmissions = [];

let statusMonitor = null;
let lastBrowserStatus = "";

function broadcastBrowserStatus() {
    const status = getBrowserStatus();
    const currentStatus = JSON.stringify(status);

    if (currentStatus !== lastBrowserStatus) {
        lastBrowserStatus = currentStatus;

        io.emit("browser-status", status);
        io.emit("tab-status", getTabStatus());

        console.log("Dashboard browser status updated.");
    }
}

function startStatusMonitor() {
    if (statusMonitor) return;

    lastBrowserStatus = JSON.stringify(getBrowserStatus());

    statusMonitor = setInterval(() => {
        broadcastBrowserStatus();
    }, 500);

    statusMonitor.unref();
}

app.get("/health", (req, res) => {
    res.json({ status: "online", application: "SyncBrowser" });
});

app.get("/api/browsers", (req, res) => {
    res.json(getBrowserStatus());
});

app.get("/api/tabs", (req, res) => {
    res.json(getTabStatus());
});

// Receive and record an independent demonstration form submission
app.post("/api/test-submissions", (req, res) => {
    const { accountId, fullName, email, message } = req.body;

    if (
        !Number.isInteger(accountId) ||
        accountId < 1 ||
        accountId > 5
    ) {
        return res.status(400).json({
            success: false,
            error: "A valid browser account ID is required."
        });
    }

    if (
        typeof fullName !== "string" ||
        typeof email !== "string" ||
        typeof message !== "string" ||
        !fullName.trim() ||
        !email.trim() ||
        !message.trim()
    ) {
        return res.status(400).json({
            success: false,
            error: "Please complete all form fields."
        });
    }

    const submission = {
        id: testSubmissions.length + 1,
        accountId,
        fullName: fullName.trim(),
        email: email.trim(),
        message: message.trim(),
        submittedAt: new Date().toISOString(),
        status: "Recorded"
    };

    testSubmissions.push(submission);

    console.log(
        `Form submission recorded for Account ${accountId}.`
    );

    io.emit("test-submission-recorded", submission);

    res.status(201).json({
        success: true,
        accountId,
        submission
    });
});

// View all demonstration form submissions
app.get("/api/test-submissions", (req, res) => {
    res.json({
        total: testSubmissions.length,
        submissions: testSubmissions
    });
});

app.post("/api/browsers/:id/start", async (req, res) => {
    try {
        const status = await startBrowser(Number(req.params.id));
        broadcastBrowserStatus();
        res.json({ success: true, browsers: status });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message,
            browsers: getBrowserStatus()
        });
    }
});

app.post("/api/browsers/:id/stop", async (req, res) => {
    try {
        const status = await stopBrowser(Number(req.params.id));
        broadcastBrowserStatus();
        res.json({ success: true, browsers: status });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

app.post("/api/browsers/start", async (req, res) => {
    try {
        const status = await launchBrowsers();
        broadcastBrowserStatus();
        res.json({ success: true, browsers: status });
    } catch (error) {
        broadcastBrowserStatus();
        res.status(500).json({
            success: false,
            error: error.message,
            browsers: getBrowserStatus()
        });
    }
});

app.post("/api/browsers/stop", async (req, res) => {
    try {
        const status = await stopBrowsers();
        broadcastBrowserStatus();
        res.json({ success: true, browsers: status });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

app.post("/api/browsers/navigate", async (req, res) => {
    try {
        const results = await navigateBrowsers(req.body.url);
        res.json({ success: true, results });
    } catch (error) {
        res.status(400).json({
            success: false,
            error: error.message
        });
    }
});

app.post("/api/browsers/navigation/:action", async (req, res) => {
    try {
        const results = await controlBrowserPages(req.params.action);
        res.json({ success: true, results });
    } catch (error) {
        res.status(400).json({
            success: false,
            error: error.message
        });
    }
});

app.post("/api/tabs/new", async (req, res) => {
    try {
        const results = await createTab(req.body.url || "");
        res.json({
            success: true,
            results,
            tabs: getTabStatus()
        });
    } catch (error) {
        res.status(400).json({
            success: false,
            error: error.message
        });
    }
});

app.post("/api/tabs/switch", async (req, res) => {
    try {
        const results = await switchTab(Number(req.body.index));
        res.json({
            success: true,
            results,
            tabs: getTabStatus()
        });
    } catch (error) {
        res.status(400).json({
            success: false,
            error: error.message
        });
    }
});

app.post("/api/tabs/close", async (req, res) => {
    try {
        const results = await closeTab(Number(req.body.index));
        res.json({
            success: true,
            results,
            tabs: getTabStatus()
        });
    } catch (error) {
        res.status(400).json({
            success: false,
            error: error.message
        });
    }
});

app.post("/api/sync", (req, res) => {
    const enabled = req.body.enabled;

    if (typeof enabled !== "boolean") {
        return res.status(400).json({
            success: false,
            error: "A boolean enabled value is required."
        });
    }

    setSynchronization(enabled);

    res.json({
        success: true,
        synchronization: enabled
    });
});

function startServer(port = 3000) {
    return new Promise((resolve, reject) => {
        if (server.listening) {
            return resolve(server.address().port);
        }

        const handleError = error => reject(error);
        server.once("error", handleError);

        server.listen(port, "127.0.0.1", () => {
            server.removeListener("error", handleError);
            startStatusMonitor();

            console.log(`SyncBrowser is running on port ${port}`);
            resolve(server.address().port);
        });
    });
}

async function stopServer() {
    if (statusMonitor) {
        clearInterval(statusMonitor);
        statusMonitor = null;
    }

    await stopBrowsers();

    if (!server.listening) return;

    await new Promise((resolve, reject) => {
        server.close(error => {
            if (error) reject(error);
            else resolve();
        });
    });

    console.log("SyncBrowser server stopped.");
}

if (require.main === module) {
    startServer(3000).catch(error => {
        console.error("Server startup failed:", error.message);
        process.exit(1);
    });
}

module.exports = {
    app,
    server,
    io,
    startServer,
    stopServer
};
