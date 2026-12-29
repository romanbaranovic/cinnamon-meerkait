// Run with: cjs tests/sessions.test.js
const ByteArray = imports.byteArray, GLib = imports.gi.GLib;
const module = {};
new Function('module', ByteArray.toString(GLib.file_get_contents('meerkait@romanbaranovic/sessions.js')[1]))(module);
const S = module.exports;
let failed = 0;
function check(name, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) failed++;
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: ${JSON.stringify(got)}`}`);
}
const s = (id, state, since, more) => Object.assign({ id, state, since, window: 1, title: id }, more);
const all = [s('a', 'idle', 5), s('b', 'done', 9), s('c', 'needs', 1), s('d', 'working', 3), s('e', 'failed', 2)];
check('damaged file', S.parse('{"id":'), null);
check('unknown state', S.parse('{"id":"x","state":"y"}'), null);
check('counts', S.count(all, {}), { needs: 2, done: 1, working: 1 });
check('seen work is not counted', S.count(all, { b: 9 }).done, 0);
check('newer work counts again', S.count(all, { b: 8 }).done, 1);
check('order', S.sort(all, {}).map(x => x.id).join(''), 'cebda');
check('news: finished', S.news(s('a', 'working', 1), s('a', 'done', 2)), 'done');
check('news: nothing changed', S.news(all[1], all[1]), null);
check('news: second question', S.news(s('a', 'needs', 1), s('a', 'needs', 2)), 'needs');
check('news: started working', S.news(null, all[3]), null);
check('visible: another tab', S.visible(all[0], [all[0]], 1, 'btop'), false);
check('visible: new conversation', S.visible(s('x', 'done', 1), [all[0]], 1, '✳ Claude Code'), true);
check('visible: shortened title', S.visible(s('x', 'done', 1, { title: 'Dlhý náz…' }), all, 1, '✳ Dlhý názov'), true);
check('visible: other window', S.visible(all[0], [all[0]], 2, 'a'), false);
check('visible: tab by title', [S.visible(s('aaa', 'done', 1), all, 1, '◐ aaa'), S.visible(s('aaa', 'done', 1), all, 1, 'zzz')], [true, false]);
const agy = s('g', 'done', 1, { program: 'antigravity', title: 'Nejaký názov' });
const cx = s('x', 'done', 1, { program: 'codex', title: 'a', project: 'c++ (1)' });
check('visible: antigravity', [S.visible(agy, [agy, all[0]], 1, 'Antigravity CLI'), S.visible(agy, [agy, agy], 1, 'Antigravity CLI'), S.visible(agy, [agy], 1, 'btop')], [true, false, false]);
check('visible: codex', ['⠸ Run | c++ (1)', '⠸ c++ (1)', 'c++ (1)', 'mc'].map(t => S.visible(cx, [cx], 1, t)), [true, true, true, false]);
const at = (h, m) => new Date(2026, 11, 29, h, m);
const T = (h, m) => ({ h, m, s: 0 });
check('quiet over midnight', [[21, 59], [22, 0], [3, 0], [6, 59], [7, 0]].map(([h, m]) => S.quiet(T(22, 0), T(7, 0), at(h, m))), [false, true, true, true, false]);
check('quiet in one day', [[12, 59], [13, 30], [14, 0]].map(([h, m]) => S.quiet(T(13, 0), T(14, 0), at(h, m))), [false, true, false]);
check('limits', S.limits('{"limits":[{"name":"5 h","used":31.6,"resets":500},{"name":"7 d","used":80,"resets":90},{"name":"x","used":0,"resets":null}]}', 100),
    [{ name: '5 h', used: 32, left: 400 }, { name: '7 d', used: 0, left: 0 }, { name: 'x', used: 0, left: 0 }]);
check('limits: no file', S.limits('', 1), []);
check('minutes', S.minutes(s('a', 'done', 100), 100 + 185), 3);
if (failed) imports.system.exit(1);
