
const { app, BrowserWindow, dialog } = require("electron");
const path = require("path");

const PORT = 3000;

let mainWindow;
let serverModule;
let quitting = false;

async function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        minWidth: 1000,
        minHeight: 650,
        title: "SyncBrowser",
        backgroundColor: "#0f172a",
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    await mainWindow.loadURL(`http://127.0.0.1:${PORT}`);

    mainWindow.on("closed", () => {
        mainWindow = null;
    });
}

app.whenReady().then(async () => {
    try {
        // Configure the bundled Playwright Chromium location.
        process.env.PLAYWRIGHT_BROWSERS_PATH = app.isPackaged
            ? path.join(process.resourcesPath, "browsers")
            : path.join(__dirname, "browsers");

        // Store browser profiles in a writable application folder.
        process.env.SYNCBROWSER_PROFILE_DIR = app.isPackaged
            ? path.join(app.getPath("userData"), "profiles")
            : path.join(__dirname, "profiles");

        // Load the server only after setting the environment paths.
        serverModule = require("./server");

        await serverModule.startServer(PORT);

        await createWindow();

    } catch (error) {
        dialog.showErrorBox(
            "SyncBrowser startup error",
            error.message
        );

        app.quit();
    }
});

app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

app.on("before-quit", async (event) => {
    if (quitting) return;

    event.preventDefault();
    quitting = true;

    try {
        if (serverModule) {
            await serverModule.stopServer();
        }
    } catch (error) {
        console.error("Shutdown error:", error.message);
    }

    app.quit();
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
        app.quit();
    }
});
