const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');

test('the release recognizes old and current signer output without accepting a different identity', () => {
  const content = readFileSync(path.join(__dirname, '..', '.github/workflows/release-apk.yml'), 'utf8');
  const command = content.split('\n').find((line) => line.trim().startsWith('actual=$(')).trim();
  const expected = readFileSync(path.join(__dirname, '..', '.github/android-signer.sha256'), 'utf8').trim();
  const directory = mkdtempSync(path.join(os.tmpdir(), 'avido-signing-'));
  const extract = (output) => {
    writeFileSync(path.join(directory, 'apk-signer.txt'), output);
    return execFileSync('bash', ['-c', command + '\nprintf "%s" "$actual"'], {
      cwd: directory, env: { ...process.env, RUNNER_TEMP: directory }, encoding: 'utf8',
    });
  };
  try {
    for (const prefix of ['Signer #1', 'Signer #2', 'V1 Signer', 'V2 Signer', 'V3 Signer', 'V3 Signer:']) {
      assert.equal(extract(`${prefix} certificate SHA-256 digest: ${expected.toUpperCase()}\r\n`), expected);
    }
    assert.equal(extract(`V2 Signer certificate SHA-256 digest: ${expected}\nV3 Signer certificate SHA-256 digest: ${expected}\n`), expected);
    assert.notEqual(extract(`Signer #1 certificate SHA-256 digest: ${'0'.repeat(64)}\n`), expected);
    assert.notEqual(extract('Unrecognized certificate output\n'), expected);
    assert.notEqual(extract(`Signer #1 certificate SHA-256 digest: ${expected}\nSigner #2 certificate SHA-256 digest: ${'0'.repeat(64)}\n`), expected);
    assert.match(content, /if \[ "\$actual" != "\$expected" \]; then/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the release and the local QA app keep separate Android identities', () => {
  const config = (env) => {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(readFileSync(path.join(root, 'app.config.ts'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText, { exports, process: { env } });
    return exports.default({ config: {} });
  };
  assert.equal(config({}).android.package, 'com.alexfdez.avido');
  assert.equal(config({ AVIDO_LOCAL_QA: '1' }).android.package, 'com.alexfdez.avido.local');
});

test('releases without a private key keep the debug signing fallback', () => {
  let gradle = `android { signingConfigs { debug { storeFile file('debug.keystore') } } buildTypes { release { signingConfig signingConfigs.debug } } }`;
  const context = { module: { exports: {} }, require: () => ({ withAppBuildGradle: (cfg, transform) => {
    const result = transform({ modResults: { contents: gradle } });
    gradle = result.modResults.contents;
    return cfg;
  } }) };
  vm.runInNewContext(readFileSync(path.join(root, 'plugins/with-release-signing.js'), 'utf8'), context);
  context.module.exports({});
  assert.match(gradle, /signingConfig signingConfigs.release/);
  assert.match(gradle, /else \{\s*storeFile file\('debug.keystore'\)/);
});
