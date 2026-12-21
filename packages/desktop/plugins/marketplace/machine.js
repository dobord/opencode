// Requests are admitted once per page target. A response for another server
// or a closed page must not update this page or open a confirmation there.
function step(state, event) {
    switch (event.type) {
        case "target":
            return state.server === event.server ? state : { type: "idle", server: event.server };
        case "start":
            return state.type === "idle" && state.server === event.server
                ? { type: "busy", server: event.server, request: event.request }
                : state;
        case "finish":
            return state.type === "busy" && state.request === event.request
                ? { type: "idle", server: state.server }
                : state;
    }
    return state;
}

module.exports = { step };
