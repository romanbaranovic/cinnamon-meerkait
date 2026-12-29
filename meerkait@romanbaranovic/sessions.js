// The rules of the applet, without anything from the desktop, so they can be tested

const ORDER = ['needs', 'failed', 'done', 'working', 'idle'];

function parse(text) {
    try {
        const session = JSON.parse(text);
        return session && session.id && ORDER.includes(session.state) ? session : null;
    } catch (e) {
        return null; // damaged file
    }
}

// Finished work that was already looked at is nothing new
function shown(session, seen) {
    return session.state === 'done' && seen[session.id] === session.since ? 'idle' : session.state;
}

function count(sessions, seen) {
    const result = { needs: 0, done: 0, working: 0 };
    for (const session of sessions) {
        const state = shown(session, seen);
        if (state === 'failed') result.needs++;
        else if (state in result) result[state]++;
    }
    return result;
}

function sort(sessions, seen) {
    const rank = s => ORDER.indexOf(shown(s, seen));
    return sessions.slice().sort((a, b) => rank(a) - rank(b) || b.since - a.since);
}

// What to announce after a file changed: 'needs', 'failed', 'done' or null
function news(before, now) {
    if (!['needs', 'failed', 'done'].includes(now.state)) return null;
    if (before && before.state === now.state && before.since === now.since) return null;
    return now.state;
}

// Is the user looking at this session? Other tabs share the window, so its title decides.
// Without the name of the conversation there, the name of the program or project must do,
// but only when no other session of the same program could be meant.
const HINTS = {
    claude: () => /claude code/i,
    antigravity: () => /antigravity/i,
    codex: s => new RegExp(`(^|[|] |^\\S )${s.project.replace(/[^\w ]/g, '\\$&')}$`),
};

function visible(session, sessions, window, title) {
    if (!window || session.window !== window) return false;
    const name = String(session.title || '').replace(/…$/, '');
    if (name && String(title).includes(name)) return true;
    const program = session.program || 'claude';
    const hint = HINTS[program];
    return Boolean(hint) && hint(session).test(title) &&
        sessions.filter(s => s.window === window && (s.program || 'claude') === program).length === 1;
}

function minutes(session, now) {
    return Math.max(0, Math.floor((now - session.since) / 60));
}

// Is it quiet now? The hours may go over midnight.
function quiet(from, to, now) {
    const start = from.h * 60 + from.m, end = to.h * 60 + to.m;
    const minute = now.getHours() * 60 + now.getMinutes();
    return start <= end ? minute >= start && minute < end : minute >= start || minute < end;
}

// Limits of one program, those that have started again since are at zero
function limits(text, now) {
    try {
        return JSON.parse(text).limits.map(({ name, used, resets }) => {
            const over = Boolean(resets) && resets <= now;
            return { name, used: over ? 0 : Math.round(used), left: resets && !over ? resets - now : 0 };
        });
    } catch (e) {
        return [];
    }
}

module.exports = { quiet, limits, parse, shown, count, sort, news, visible, minutes };
