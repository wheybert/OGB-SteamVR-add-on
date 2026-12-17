import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.join(root, 'src', 'steamvr', 'OscGoesBrrr.SteamVR.csproj');
const output = path.join(root, 'src', 'steamvr', 'publish');

fs.mkdirSync(output, {recursive: true});

if (process.platform !== 'win32' && process.env['STEAMVR_BUILD'] !== '1') process.exit(0);

const build = spawnSync('dotnet', [
    'publish',
    project,
    '--configuration', 'Release',
    '--runtime', 'win-x64',
    '--self-contained', 'true',
    '--output', output,
], {cwd: root, stdio: 'inherit'});

if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);