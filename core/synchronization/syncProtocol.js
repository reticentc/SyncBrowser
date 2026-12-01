
const ALLOWED_ACTIONS = [
    "input",
    "click",
    "scroll",
    "change"
];

function isValidSelector(selector) {
    return (
        typeof selector === "string" &&
        selector.length > 0 &&
        selector.length <= 1000
    );
}

function normalizeSyncAction(action) {
    if (!action || typeof action !== "object") {
        return null;
    }

    if (!ALLOWED_ACTIONS.includes(action.type)) {
        return null;
    }

    if (action.type === "input") {
        if (
            !isValidSelector(action.selector) ||
            typeof action.value !== "string"
        ) {
            return null;
        }

        return {
            type: "input",
            selector: action.selector,
            value: action.value
        };
    }

    if (action.type === "click") {
        if (!isValidSelector(action.selector)) {
            return null;
        }

        return {
            type: "click",
            selector: action.selector
        };
    }

    if (action.type === "change") {
        if (
            !isValidSelector(action.selector) ||
            !["checkbox", "radio", "select"].includes(action.control) ||
            typeof action.value !== "string" &&
                typeof action.value !== "boolean"
        ) {
            return null;
        }

        return {
            type: "change",
            selector: action.selector,
            control: action.control,
            value: action.value
        };
    }

    if (action.type === "scroll") {
        if (
            !Number.isFinite(action.x) ||
            !Number.isFinite(action.y)
        ) {
            return null;
        }

        return {
            type: "scroll",
            x: action.x,
            y: action.y
        };
    }

    return null;
}

module.exports = {
    normalizeSyncAction,
    ALLOWED_ACTIONS
};
