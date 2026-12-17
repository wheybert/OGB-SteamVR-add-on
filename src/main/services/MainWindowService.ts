import {app, BrowserWindow, nativeImage, shell} from "electron";
import {spawn, type ChildProcessWithoutNullStreams} from "node:child_process";
import path from "path";
import {Service} from "typedi";
import {IpcEventArgs, IpcEventChannel, SteamVRInputEvent} from "../../common/application/ipcContract";
import iconDataUrl from '../../icons/ogb-logo.png?inline';

@Service()
export default class MainWindowService {
    private static readonly DASHBOARD_WIDTH = 1024;
    private static readonly DASHBOARD_HEIGHT = 768;
    private static readonly DASHBOARD_FRAME_INTERVAL_MS = 250;
    private mainWindow?: BrowserWindow;
    private dashboardProcess?: ChildProcessWithoutNullStreams;
    private dashboardCaptureTimer?: NodeJS.Timeout;
    private dashboardCaptureInProgress = false;

    constructor() {
        app.whenReady().then(() => {
            this.createOrFocus(!process.argv.includes('--steamvr-dashboard'));
            app.on('activate', () => this.createOrFocus());
            if (process.argv.includes('--steamvr-dashboard')) this.startDashboardHost();
        }).then();
        app.on('second-instance', (_event, commandLine) => {
            const dashboardRequested = commandLine.includes('--steamvr-dashboard');
            this.createOrFocus(!dashboardRequested);
            if (dashboardRequested) this.startDashboardHost();
        });
        app.once('before-quit', () => this.stopDashboardHost());
    }

    private get() {
        return this.mainWindow && !this.mainWindow.isDestroyed() ? this.mainWindow : undefined;
    }

    send<C extends IpcEventChannel>(channel: C, ...args: IpcEventArgs<C>) {
        const window = this.get();
        if (!window) return false;
        window.webContents.send(channel, ...args);
        return true;
    }

    enableSteamVRDashboard() {
        this.startDashboardHost();
    }

    private createOrFocus(show = true) {
        const existing = this.get();
        if (existing) {
            if (show) {
                if (existing.isMinimized()) existing.restore();
                existing.show();
                existing.focus();
            }
            return existing;
        }

        const created = this.mainWindow = new BrowserWindow({
            width: 1024,
            height: 768,
            show,
            webPreferences: {
                preload: path.join(app.getAppPath(), 'out/preload/index.cjs'),
            },
            icon: nativeImage.createFromDataURL(iconDataUrl),
            title: 'OscGoesBrrr v' + app.getVersion()
        });
        created.setMenuBarVisibility(false);
        const rendererUrl = process.env['ELECTRON_RENDERER_URL'];
        if (rendererUrl) {
            created.loadURL(rendererUrl);
        } else {
            created.loadFile(path.join(app.getAppPath(), 'out/renderer/index.html'));
        }
        created.webContents.once('did-finish-load', () => this.startDashboardCapture());
        created.on('closed', () => this.mainWindow = undefined);
        created.on('page-title-updated', e => e.preventDefault());
        created.webContents.setWindowOpenHandler(details => {
            shell.openExternal(details.url);
            return {action: 'deny'};
        });
        return created;
    }

    private startDashboardHost() {
        if (this.dashboardProcess) return;

        const packagedHostPath = path.join(process.resourcesPath, 'steamvr', 'OscGoesBrrr.SteamVR.exe');
        const projectPath = path.join(app.getAppPath(), 'src', 'steamvr', 'OscGoesBrrr.SteamVR.csproj');
        const command = app.isPackaged ? packagedHostPath : 'dotnet';
        const args = app.isPackaged
            ? [app.getPath('exe'), '--steamvr-dashboard', path.join(app.getPath('userData'), 'steamvr', 'oscgoesbrrr.vrmanifest'), '1']
            : ['run', '--project', projectPath, '--', app.getPath('exe'), '--steamvr-dashboard', path.join(app.getPath('userData'), 'steamvr', 'oscgoesbrrr.vrmanifest'), '0'];

        try {
            const child = spawn(command, args, {cwd: app.getAppPath(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
            this.dashboardProcess = child;
            let output = '';
            child.stdout.setEncoding('utf8');
            child.stdout.on('data', chunk => {
                output += chunk;
                const lines = output.split(/\r?\n/);
                output = lines.pop() ?? '';
                for (const line of lines) this.handleDashboardMessage(line);
            });
            child.stderr.setEncoding('utf8');
            child.stderr.on('data', chunk => console.error(`[SteamVR] ${String(chunk).trim()}`));
            child.on('error', error => console.error('Failed to launch the SteamVR dashboard host', error));
            child.on('exit', () => {
                if (this.dashboardProcess !== child) return;
                this.dashboardProcess = undefined;
                this.stopDashboardCapture();
            });
        } catch (error) {
            console.error('Failed to launch the SteamVR dashboard host', error);
        }
    }

    private handleDashboardMessage(line: string) {
        if (!line) return;
        try {
            const value = JSON.parse(line) as Partial<SteamVRInputEvent>;
            if (value.type === 'scroll' && typeof value.x === 'number' && typeof value.y === 'number') {
                this.send('steamvr:input', {type: 'scroll', x: value.x, y: value.y});
            } else if (value.type === 'mouse'
                && typeof value.eventType === 'string'
                && ['VREvent_MouseMove', 'VREvent_MouseButtonDown', 'VREvent_MouseButtonUp'].includes(value.eventType)
                && typeof value.x === 'number'
                && typeof value.y === 'number'
                && typeof value.button === 'number') {
                this.send('steamvr:input', {
                    type: 'mouse',
                    eventType: value.eventType as Extract<SteamVRInputEvent, {type: 'mouse'}>['eventType'],
                    x: value.x,
                    y: value.y,
                    button: value.button,
                });
            }
        } catch (error) {
            console.error('Ignored an invalid SteamVR dashboard event', error);
        }
    }

    private startDashboardCapture() {
        if (!this.dashboardProcess || this.dashboardCaptureTimer) return;
        this.dashboardCaptureTimer = setInterval(() => void this.captureDashboardFrame(), MainWindowService.DASHBOARD_FRAME_INTERVAL_MS);
        this.dashboardCaptureTimer.unref();
        void this.captureDashboardFrame();
    }

    private stopDashboardCapture() {
        if (this.dashboardCaptureTimer) clearInterval(this.dashboardCaptureTimer);
        this.dashboardCaptureTimer = undefined;
    }

    private async captureDashboardFrame() {
        const window = this.get();
        const child = this.dashboardProcess;
        if (!window || !child || child.stdin.destroyed || this.dashboardCaptureInProgress) return;
        this.dashboardCaptureInProgress = true;
        try {
            const image = await window.webContents.capturePage();
            const bitmap = image.resize({width: MainWindowService.DASHBOARD_WIDTH, height: MainWindowService.DASHBOARD_HEIGHT}).toBitmap();
            for (let offset = 0; offset < bitmap.length; offset += 4) {
                const red = bitmap[offset] ?? 0;
                bitmap[offset] = bitmap[offset + 2] ?? 0;
                bitmap[offset + 2] = red;
            }

            const headerSize = 12;
            const packet = Buffer.allocUnsafe(headerSize + bitmap.length);
            packet.writeInt32LE(MainWindowService.DASHBOARD_WIDTH, 0);
            packet.writeInt32LE(MainWindowService.DASHBOARD_HEIGHT, 4);
            packet.writeInt32LE(bitmap.length, 8);
            bitmap.copy(packet, headerSize);
            if (child.stdin.writableLength < packet.length * 2) child.stdin.write(packet);
        } catch (error) {
            console.error('Failed to capture the OSCgoesbrr settings for SteamVR', error);
        } finally {
            this.dashboardCaptureInProgress = false;
        }
    }

    private stopDashboardHost() {
        this.stopDashboardCapture();
        const child = this.dashboardProcess;
        this.dashboardProcess = undefined;
        if (!child) return;
        child.stdin.end();
        const forceStop = setTimeout(() => child.kill(), 500);
        forceStop.unref();
    }
}
