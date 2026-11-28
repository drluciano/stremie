#!/usr/bin/env node
/**
 * Creates (once) and restores the Android release signing key for CI, so sideloaded APKs keep the same
 * signature and each new build installs over the old one.
 *
 *   node scripts/android-keystore.mjs bootstrap   # generate a keystore with keytool, save it encrypted to credentials/android.enc
 *   node scripts/android-keystore.mjs restore     # decrypt it to credentials/android.jks and print the env lines for signing
 *
 * Env: ASC_KEY_P8 (already a repo secret for TestFlight). The encryption key is derived from it, like
 * credentials/ios.enc, so no extra secret is needed. If that secret is ever replaced, delete
 * credentials/android.enc and a new key is made; Android will then ask you to uninstall the old build once.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ENC_PATH = path.join(root, 'credentials', 'android.enc');
const JKS_PATH = path.join(root, 'credentials', 'android.jks');
const SECRET = (process.env.ASC_KEY_P8 || '').replace(/\\n/g, '\n').trim();
if (!SECRET) {
  console.error('Missing GitHub secret: ASC_KEY_P8 (it also encrypts the Android signing key).');
  process.exit(1);
}

const encKey = () => crypto.createHash('sha256').update('stremie-android-keystore\n' + SECRET).digest();
function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj)), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
}
function decrypt(text) {
  const { iv, tag, data } = JSON.parse(text);
  const d = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString());
}

function bootstrap() {
  if (fs.existsSync(ENC_PATH)) {
    console.log('credentials/android.enc already exists; nothing to do.');
    return;
  }
  const password = crypto.randomBytes(24).toString('base64url');
  const alias = 'stremie';
  fs.mkdirSync(path.dirname(JKS_PATH), { recursive: true });
  fs.rmSync(JKS_PATH, { force: true });
  execFileSync('keytool', [
    '-genkeypair', '-noprompt', '-v',
    '-storetype', 'PKCS12', '-keystore', JKS_PATH,
    '-alias', alias, '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000',
    '-storepass', password, '-keypass', password,
    '-dname', 'CN=Stremie, O=drluciano',
  ], { stdio: 'inherit' });
  const keystore = fs.readFileSync(JKS_PATH).toString('base64');
  fs.rmSync(JKS_PATH, { force: true });
  fs.writeFileSync(ENC_PATH, encrypt({ keystore, alias, password }) + '\n');
  console.log('Created credentials/android.enc');
}

function restore() {
  const { keystore, alias, password } = decrypt(fs.readFileSync(ENC_PATH, 'utf8'));
  fs.writeFileSync(JKS_PATH, Buffer.from(keystore, 'base64'));
  // Lines for $GITHUB_ENV. The password is random and only ever lives in CI memory.
  process.stdout.write(`ANDROID_KEYSTORE=${JKS_PATH}\nANDROID_KEY_ALIAS=${alias}\nANDROID_KEY_PASSWORD=${password}\n`);
}

const cmd = process.argv[2];
if (cmd === 'bootstrap') bootstrap();
else if (cmd === 'restore') restore();
else {
  console.error('Usage: node scripts/android-keystore.mjs bootstrap|restore');
  process.exit(1);
}
