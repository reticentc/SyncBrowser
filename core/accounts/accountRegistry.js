
const accounts = new Map();

let masterId = null;

// Register a running account
function registerAccount(id) {
    if (!Number.isInteger(id) || id < 1 || id > 5) {
        throw new Error("Account ID must be between 1 and 5.");
    }

    accounts.set(id, {
        id,
        status: "Running"
    });

    // First running account becomes master
    if (masterId === null) {
        masterId = id;
    }

    return getAccountStatus();
}

// Remove an account
function unregisterAccount(id) {
    accounts.delete(id);

    // Select another master if necessary
    if (masterId === id) {
        masterId = accounts.size > 0
            ? Math.min(...accounts.keys())
            : null;
    }

    return getAccountStatus();
}

// Set the master account
function setMaster(id) {
    if (!accounts.has(id)) {
        throw new Error("The selected account is not running.");
    }

    masterId = id;

    return getAccountStatus();
}

// Get the current master
function getMasterId() {
    return masterId;
}

// Get all five account statuses
function getAccountStatus() {
    return Array.from({ length: 5 }, (_, index) => {
        const id = index + 1;
        const running = accounts.has(id);

        return {
            id,
            status: running ? "Running" : "Stopped",
            role: masterId === id ? "Master" : "Follower"
        };
    });
}

// Check whether an account is running
function isAccountRunning(id) {
    return accounts.has(id);
}

module.exports = {
    registerAccount,
    unregisterAccount,
    setMaster,
    getMasterId,
    getAccountStatus,
    isAccountRunning
};
