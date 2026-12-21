const root = "/api/experimental/marketplace";
const operations = `${root}/operations`;

function assertOk(answer) {
    if (!answer.ok || answer.json?.ok === false) {
        throw new Error(answer.json?.message || answer.error || answer.text || String(answer.status));
    }
    return answer.json;
}

// Servers with the background flag disabled still expose revision-checked
// mutations. Fall back only when the server explicitly rejects admission.
async function submit(request, encode, command, revision, requestId, approve) {
    const queued = await request("POST", operations, { request_id: requestId, command });
    if (queued.status !== 503 || queued.json?.message !== "Enable marketplace_operations to use background Marketplace operations") {
        return { operation: assertOk(queued) };
    }
    const body = { expected_revision: revision };
    const sourcePath = `${root}/source/${encode(command.id ?? "")}`;
    const installPath = `${root}/install/${encode(command.key ?? "")}`;
    switch (command.kind) {
        case "refresh":
            assertOk(await request("POST", `${root}/refresh`, {}));
            break;
        case "prune":
            assertOk(await request("POST", `${root}/cache/prune`, { max_age_days: command.max_age_days }));
            break;
        case "source-add":
            assertOk(await request("POST", `${root}/source`, { ...body, url: command.url, trust: command.trust }));
            break;
        case "source-toggle":
            assertOk(await request("PATCH", sourcePath, { ...body, enabled: command.enabled }));
            break;
        case "source-remove":
            assertOk(await request("DELETE", sourcePath, body));
            break;
        case "update-all":
            assertOk(await request("POST", `${root}/update-all`, body));
            break;
        case "uninstall":
            assertOk(await request("DELETE", installPath, body));
            break;
        case "toggle":
            assertOk(await request("PATCH", installPath, {
                ...body, component: command.component, id: command.id, enabled: command.enabled,
            }));
            break;
        case "prepare-install": {
            const plan = assertOk(await request("POST", `${root}/plan`, { key: command.key }));
            if ((plan.requires_confirmation ?? (plan.trust_warning || plan.conflicts.length > 0 || plan.setup?.length)) &&
                !(await approve(plan))) return null;
            assertOk(await request("POST", `${root}/install`, {
                ...body,
                key: command.key,
                expected_fingerprint: plan.fingerprint,
                force: plan.conflicts.length > 0,
                accept_untrusted: plan.trust_warning,
            }));
            break;
        }
        default:
            // A prepared background plan cannot be replayed as a foreground mutation.
            assertOk(queued);
    }
    return {};
}

module.exports = { root, operations, assertOk, submit };
