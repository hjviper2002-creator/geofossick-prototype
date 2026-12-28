// Sets versionName / versionCode in android/app/build.gradle from the web suite version in sw.js
// (const V = '20261228f'), so future pushes build APKs with the matching suite version.
// Scheme: versionName = V; versionCode = YYYYMMDD * 10 + letter index (a=1 ... j=10 ...), e.g. 20261228f -> 202612286.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const sw = fs.readFileSync(path.join(repo, 'sw.js'), 'utf8');
const m = sw.match(/const V = '(\d{8})([a-z]?)'/);
if (!m) throw new Error('suite version not found in sw.js');
const versionName = m[1] + m[2];
const idx = m[2] ? m[2].charCodeAt(0) - 96 : 0;
const versionCode = Number(m[1]) * 10 + idx;
if (versionCode > 2100000000) throw new Error('versionCode out of range');
const tag = process.env.GITHUB_REF_TYPE === 'tag' ? (process.env.GITHUB_REF_NAME || '') : '';
if (tag && tag !== 'v' + versionName) console.log(`::warning::Tag ${tag} does not match suite version v${versionName}; building ${versionName}`);
const g = path.join(here, '../android/app/build.gradle');
let s = fs.readFileSync(g, 'utf8');
s = s.replace(/versionCode \d+/, `versionCode ${versionCode}`).replace(/versionName "[^"]*"/, `versionName "${versionName}"`);
fs.writeFileSync(g, s);
fs.writeFileSync(path.join(here, '../version.env'), `VERSION_NAME=${versionName}\nVERSION_CODE=${versionCode}\n`);
console.log(`versionName=${versionName} versionCode=${versionCode}`);
