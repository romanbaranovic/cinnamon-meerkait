const Applet = imports.ui.applet;
const ByteArray = imports.byteArray;
const Gettext = imports.gettext;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Main = imports.ui.main;
const Mainloop = imports.mainloop;
const MessageTray = imports.ui.messageTray;
const Pango = imports.gi.Pango;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const St = imports.gi.St;

const Sessions = require('./sessions');

const UUID = 'meerkait@romanbaranovic';
const FOLDER = `${GLib.get_user_runtime_dir()}/meerkait`;
const PROGRAMS = ['claude', 'antigravity', 'codex'];
const SOUNDS = '/usr/share/sounds/freedesktop/stereo';
const COLORS = { needs: '#e8710a', failed: '#d93025', done: '#2e9e4f', working: '#3b82f6', idle: '#9aa0a6' };
const NAMES = { claude: 'Claude', antigravity: 'Antigravity', codex: 'Codex' };
const SIGNS = { needs: '✋', failed: '✋', done: '✓', working: '●', idle: '○' };

Gettext.bindtextdomain(UUID, GLib.get_user_data_dir() + '/locale');

function _(text) {
    return Gettext.dgettext(UUID, text);
}

function read(path) {
    try {
        return ByteArray.toString(GLib.file_get_contents(path)[1]);
    } catch (e) {
        return ''; // it may have just disappeared
    }
}

class MeerkAIt extends Applet.IconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        this.setAllowedLayout(Applet.AllowedLayout.HORIZONTAL);
        this.set_applet_icon_symbolic_path(`${metadata.path}/icon-symbolic.svg`);
        this._icon = `${metadata.path}/icon-symbolic.svg`;

        this._sessions = [];
        this._seen = {};
        this._alerts = {};
        this._ready = false;
        this._window = null;
        this._title = 0;
        this._timer = 0;
        this._reload = 0;

        this.settings = new Settings.AppletSettings(this, metadata.uuid, instanceId);
        this.settings.bind('notify-done', 'notifyDone');
        this.settings.bind('sound', 'sound');
        this.settings.bind('show-limits', 'showLimits');
        this.settings.bind('quiet', 'quiet');
        this.settings.bind('quiet-from', 'quietFrom');
        this.settings.bind('quiet-to', 'quietTo');
        this.settings.bind('quiet-mode', 'quietMode');

        this._counts = {};
        for (const state of ['needs', 'done', 'working']) {
            const label = new St.Label({ style: `color: ${COLORS[state]}; font-weight: bold; padding-left: 5px;` });
            label.hide();
            this.actor.add(label, { y_align: St.Align.MIDDLE, y_fill: false });
            this._counts[state] = label;
        }

        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);
        this.menu.connect('open-state-changed', (menu, open) => {
            if (open) this._buildMenu();
        });

        GLib.mkdir_with_parents(FOLDER, 0o700);
        this._monitor = Gio.File.new_for_path(FOLDER).monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this._monitor.connect('changed', () => this._loadSoon());
        this._focus = global.display.connect('notify::focus-window', () => this._watchWindow());
        // Sessions whose terminal was closed do not say goodbye
        this._timer = Mainloop.timeout_add_seconds(20, () => {
            this._load();
            return GLib.SOURCE_CONTINUE;
        });
        this._watchWindow();
        this._load();
        this._ready = true;
    }

    // Switching tabs changes only the title of the window
    _watchWindow() {
        this._forgetWindow();
        this._window = global.display.get_focus_window();
        if (this._window) this._title = this._window.connect('notify::title', () => this._looked());
        this._looked();
    }

    _forgetWindow() {
        if (this._window && this._title) this._window.disconnect(this._title);
        this._window = null;
        this._title = 0;
    }

    _loadSoon() {
        if (this._reload) return;
        this._reload = Mainloop.timeout_add(80, () => {
            this._reload = 0;
            this._load();
            return GLib.SOURCE_REMOVE;
        });
    }

    _load() {
        const before = this._sessions;
        const now = [];
        try {
            const folder = Gio.File.new_for_path(FOLDER)
                .enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = folder.next_file(null)) !== null) {
                const name = info.get_name();
                if (name.startsWith('.') || !name.endsWith('.json')) continue;
                const session = Sessions.parse(read(`${FOLDER}/${name}`));
                if (!session) continue;
                if (session.pid && read(`/proc/${session.pid}/comm`).trim() !== (session.program || 'claude')) {
                    GLib.unlink(`${FOLDER}/${name}`);
                    continue;
                }
                if (!session.window) session.window = this._findWindow(session.pid);
                now.push(session);
            }
            folder.close(null);
        } catch (e) {
            global.logError(`${UUID}: ${e.message}`);
        }
        this._sessions = now;
        this._looked();

        for (const session of now) {
            const kind = Sessions.news(before.find(s => s.id === session.id), session);
            if (session.state !== 'done') this._closeAlert(session);
            if (kind && this._ready && !this._isVisible(session)) this._announce(session, kind);
        }
        for (const id of Object.keys(this._alerts))
            if (!now.some(s => s.id === id)) this._closeAlert({ id });
    }

    // Not every terminal tells its programs the window, then it is the window of a parent process
    _findWindow(pid) {
        const windows = global.get_window_actors().map(a => a.meta_window);
        for (let i = 0; i < 10 && pid > 1; i++) {
            const window = windows.find(w => w.get_pid() === pid);
            if (window) return window.get_xwindow();
            pid = Number(read(`/proc/${pid}/stat`).split(')').pop().trim().split(' ')[1]);
        }
        return 0;
    }

    _isVisible(session) {
        const window = global.display.get_focus_window();
        return Boolean(window) &&
            Sessions.visible(session, this._sessions, window.get_xwindow(), window.get_title());
    }

    // Everything the user is looking at counts as seen
    _looked() {
        for (const session of this._sessions)
            if (this._isVisible(session)) this._markSeen(session);
        this._show();
    }

    _markSeen(session) {
        this._seen[session.id] = session.since;
        this._closeAlert(session);
    }

    _closeAlert(session) {
        const alert = this._alerts[session.id];
        delete this._alerts[session.id];
        if (alert) alert.destroy();
    }

    _program(session) {
        return NAMES[session.program || 'claude'] || session.program;
    }

    _name(session) {
        return session.title || session.project || this._program(session);
    }

    _announce(session, kind) {
        if (kind === 'done' && !this.notifyDone) return;
        const quiet = this._isQuiet();
        if (quiet && this.quietMode === 'nothing') return;
        this._closeAlert(session);
        const titles = { needs: _('%s needs you'), failed: _('%s stopped with an error'), done: _('%s is done') };

        const source = new MessageTray.Source('MeerkAIt');
        source.createNotificationIcon = () => new St.Icon({
            gicon: new Gio.FileIcon({ file: Gio.File.new_for_path(this._icon) }),
            icon_type: St.IconType.SYMBOLIC, icon_size: 24, style: `color: ${COLORS[kind]};`,
        });
        source._setSummaryIcon(source.createNotificationIcon());
        Main.messageTray.add(source);
        const text = session.message ? `${this._name(session)}\n${session.message}` : this._name(session);
        const alert = new MessageTray.Notification(source, titles[kind].replace('%s', this._program(session)), text, { silent: true });
        alert.addButton('open', _('Open'));
        alert.connect('action-invoked', () => this._open(session));
        alert.connect('clicked', () => this._open(session));
        alert.connect('destroy', () => {
            if (this._alerts[session.id] === alert) delete this._alerts[session.id];
        });
        this._alerts[session.id] = alert;
        source.notify(alert);
        if (this.sound && !quiet)
            Main.soundManager.playSoundFile(0, `${SOUNDS}/${kind === 'done' ? 'complete' : 'window-question'}.oga`);
    }

    // Brings the window forward, and in Ghostty also the right tab
    _open(session) {
        this._markSeen(session);
        const actor = global.get_window_actors().find(a => a.meta_window.get_xwindow() === session.window);
        if (actor) Main.activateWindow(actor.meta_window, global.get_current_time());
        if (/^0x[0-9a-f]+$/i.test(session.surface || '')) {
            const surface = BigInt(session.surface).toString();
            Gio.Subprocess.new(['gdbus', 'call', '--session', '--dest', 'com.mitchellh.ghostty',
                '--object-path', '/com/mitchellh/ghostty', '--method', 'org.gtk.Actions.Activate',
                'present-surface', `[<uint64 ${surface}>]`, '{}'], Gio.SubprocessFlags.STDOUT_SILENCE);
        }
        this._show();
    }

    _show() {
        const counts = Sessions.count(this._sessions, this._seen);
        for (const state of Object.keys(this._counts)) {
            this._counts[state].set_text(`${SIGNS[state]} ${counts[state]}`);
            this._counts[state].visible = counts[state] > 0;
        }
        const lines = [];
        if (counts.needs) lines.push(_('Waiting for you: %d').replace('%d', counts.needs));
        if (counts.done) lines.push(_('Done: %d').replace('%d', counts.done));
        if (counts.working) lines.push(_('Working: %d').replace('%d', counts.working));
        this.set_applet_tooltip(lines.length ? lines.join('\n') : _('Nobody is working'));
    }

    _isQuiet() {
        return this.quiet && Sessions.quiet(this.quietFrom, this.quietTo, new Date());
    }

    _clock(time) {
        return `${time.h}:${String(time.m).padStart(2, '0')}`;
    }

    _duration(minutes) {
        if (minutes < 60) return _('%d min').replace('%d', minutes);
        if (minutes < 48 * 60) return _('%d h').replace('%d', Math.floor(minutes / 60));
        return _('%d d').replace('%d', Math.floor(minutes / 1440));
    }

    _ago(session) {
        const minutes = Sessions.minutes(session, Date.now() / 1000);
        return minutes < 1 ? _('now') : this._duration(minutes);
    }

    _buildMenu() {
        this.menu.removeAll();
        const words = { needs: _('needs you'), failed: _('error'), done: _('done'), working: _('working'), idle: _('resting') };
        for (const session of Sessions.sort(this._sessions, this._seen)) {
            const state = Sessions.shown(session, this._seen);
            const item = new PopupMenu.PopupBaseMenuItem();
            // One actor for both, the columns of a menu are as wide as their widest item
            const row = new St.BoxLayout();
            row.add(new St.Label({ text: SIGNS[state], style: `color: ${COLORS[state]}; font-weight: bold; width: 26px;` }));
            const box = new St.BoxLayout({ vertical: true, style: 'width: 340px;' });
            const title = new St.Label({ text: this._name(session), style: 'font-weight: bold;' });
            const detail = new St.Label({
                text: [this._program(session), session.project, session.message].filter(Boolean).join(' · '), style: 'font-size: 0.9em;',
            });
            for (const label of [title, detail]) {
                label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
                box.add(label);
            }
            row.add(box);
            item.addActor(row);
            item.addActor(new St.Label({ text: `${words[state]}, ${this._ago(session)}` }),
                { expand: true, align: St.Align.END });
            item.connect('activate', () => this._open(session));
            this.menu.addMenuItem(item);
        }
        if (!this._sessions.length)
            this.menu.addMenuItem(new PopupMenu.PopupMenuItem(_('No session is open'), { reactive: false }));
        if (this.showLimits) this._addLimits();
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        if (this._isQuiet())
            this.menu.addMenuItem(new PopupMenu.PopupMenuItem(
                _('Quiet hours until %s').replace('%s', this._clock(this.quietTo)), { reactive: false }));
        const sound = new PopupMenu.PopupSwitchMenuItem(_('Sound'), this.sound);
        sound.connect('toggled', (item, on) => { this.sound = on; });
        this.menu.addMenuItem(sound);
    }

    _addLimits() {
        const now = Date.now() / 1000;
        const rows = PROGRAMS.map(program => [program, Sessions.limits(read(`${FOLDER}/limits/${program}.json`), now)])
            .filter(([program, limits]) => limits.length);
        if (!rows.length) return;
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        for (const [program, limits] of rows) {
            const item = new PopupMenu.PopupBaseMenuItem({ reactive: false });
            const box = new St.BoxLayout();
            box.add(new St.Label({ text: NAMES[program], style: 'font-weight: bold; width: 110px;' }));
            for (const limit of limits) {
                const color = limit.used >= 90 ? COLORS.failed : limit.used >= 70 ? COLORS.needs : COLORS.done;
                box.add(new St.Label({ text: `${limit.name}: `, style: 'padding-left: 14px;' }));
                box.add(new St.Label({ text: `${limit.used} %`, style: `color: ${color}; font-weight: bold;` }));
                if (limit.left)
                    box.add(new St.Label({ text: ` → ${this._duration(Math.ceil(limit.left / 60))}` }));
            }
            item.addActor(box, { span: -1 });
            this.menu.addMenuItem(item);
        }
    }

    onSave() {
        const lines = [this.sound ? _('Sound is on.') : _('Sound is off.')];
        if (this.quiet) {
            const text = this.quietMode === 'nothing' ? _('No notifications from %s to %s.') : _('No sound from %s to %s.');
            lines.push(text.replace('%s', this._clock(this.quietFrom)).replace('%s', this._clock(this.quietTo)));
        }
        Main.notify(_('MeerkAIt settings saved'), lines.join(' '));
    }

    on_applet_clicked() {
        this.menu.toggle();
    }

    on_applet_removed_from_panel() {
        if (this._timer) Mainloop.source_remove(this._timer);
        if (this._reload) Mainloop.source_remove(this._reload);
        this._timer = this._reload = 0;
        global.display.disconnect(this._focus);
        this._forgetWindow();
        this._monitor.cancel();
        for (const id of Object.keys(this._alerts)) this._closeAlert({ id });
        this.settings.finalize();
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new MeerkAIt(metadata, orientation, panelHeight, instanceId);
}
