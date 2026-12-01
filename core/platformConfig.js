
const PLATFORM_CONFIG = {
    desktop: {
        name: "SyncBrowser Desktop",
        platform: "windows",
        browserEngine: "playwright",
        supportsMultipleAccounts: true,
        supportsPersistentProfiles: true,
        maxAccounts: 5
    },

    android: {
        name: "SyncBrowser Android",
        platform: "android",
        browserEngine: "android-webview",
        supportsMultipleAccounts: true,
        supportsPersistentProfiles: true,
        maxAccounts: 5
    },

    web: {
        name: "SyncBrowser Web",
        platform: "web",
        browserEngine: "remote-browser",
        supportsMultipleAccounts: true,
        supportsPersistentProfiles: true,
        maxAccounts: 5
    }
};

function getPlatformConfig(platform) {
    const config = PLATFORM_CONFIG[platform];

    if (!config) {
        throw new Error(`Unsupported platform: ${platform}`);
    }

    return { ...config };
}

function getSupportedPlatforms() {
    return Object.keys(PLATFORM_CONFIG);
}

module.exports = {
    getPlatformConfig,
    getSupportedPlatforms
};
