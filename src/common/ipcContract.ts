import {Result} from "./result";

export interface OutputDeviceInfo {
    plugin: string;
    id: string;
    name: string;
    connected: boolean;
    showLinearActuatorOptions: boolean;
    supportsLinearPreference: boolean;
    currentLevel: number;
    lastLinkValues: number[];
}

export interface SettingsStatePayload {
    outputs: OutputDeviceInfo[];
    updateAvailable?: {
        version?: string;
        downloadUrl?: string;
        status: 'downloading' | 'installIpc' | 'download' | 'error';
    };
}

export type SteamVRInputEvent =
    | {type: 'mouse'; eventType: 'VREvent_MouseMove' | 'VREvent_MouseButtonDown' | 'VREvent_MouseButtonUp'; x: number; y: number; button: number}
    | {type: 'scroll'; x: number; y: number};

export interface IpcInvokeMap<TConfig = unknown> {
    'updater:install': {args: []; result: void};
    'config:request': {args: []; result: void};
    'config:reset': {args: []; result: void};
    'config:open': {args: []; result: string};
    'backendData:reset': {args: []; result: void};
    'backendData:open': {args: []; result: string};
    'settings-state:request': {args: []; result: void};
    'steamvr:enable': {args: []; result: void};
    'config:set': {args: [TConfig]; result: void};
    'log:history': {args: []; result: string[]};
}

export interface IpcEventMap<TConfig = unknown, TSettings extends SettingsStatePayload = SettingsStatePayload> {
    'log:line': [string];
    'config:changed': [Result<TConfig>];
    'settings-state:changed': [Result<TSettings>];
    'steamvr:input': [SteamVRInputEvent];
}

export type IpcInvokeChannel = keyof IpcInvokeMap;
export type IpcInvokeArgs<C extends IpcInvokeChannel> = IpcInvokeMap[C]['args'];
export type IpcInvokeResult<C extends IpcInvokeChannel> = IpcInvokeMap[C]['result'];

export type IpcEventChannel = keyof IpcEventMap;
export type IpcEventArgs<C extends IpcEventChannel> = IpcEventMap[C];
