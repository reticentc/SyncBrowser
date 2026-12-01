
const sessions = new Map();

// Create or update an account session
function createSession(accountId, platform = "desktop") {
    if (!Number.isInteger(accountId) || accountId < 1 || accountId > 5) {
        throw new Error("Invalid account ID.");
    }

    const session = {
        accountId,
        platform,
        status: "Active",
        createdAt: sessions.get(accountId)?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };

    sessions.set(accountId, session);

    return session;
}

// End an account session
function endSession(accountId) {
    const session = sessions.get(accountId);

    if (!session) return null;

    session.status = "Inactive";
    session.updatedAt = new Date().toISOString();

    return session;
}

// Retrieve one session
function getSession(accountId) {
    return sessions.get(accountId) || null;
}

// Retrieve all sessions
function getAllSessions() {
    return Array.from(sessions.values());
}

// Check whether a session is active
function isSessionActive(accountId) {
    return sessions.get(accountId)?.status === "Active";
}

module.exports = {
    createSession,
    endSession,
    getSession,
    getAllSessions,
    isSessionActive
};
