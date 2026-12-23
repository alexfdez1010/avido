// Turns a daily snapshot into a progress backup, which the app imports from Profile.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bucketName, login, newFile, run, SetupError, wrangler } from './cli.mjs';

const HELP = `npm run snapshot -- --day <YYYY-MM-DD> [options]

  --day <YYYY-MM-DD>   The day to go back to, before anything was saved on it (UTC)
  --config <file>      Use another Wrangler configuration file from this folder
  --env <name>         Use a Wrangler environment`;

await run(async (options) => {
  const { day } = options;
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new SetupError(HELP);
  const target = newFile(`avido-progress-${day}.json`);
  await login(options);

  const folder = mkdtempSync(path.join(tmpdir(), 'avido-snapshot-'));
  try {
    const download = path.join(folder, 'snapshot.json');
    const object = `${await bucketName(options)}/history/${day}.json`;
    const { ok, output } = wrangler(options, ['r2', 'object', 'get', object, '--remote', '--file', download], { capture: true });
    if (!ok) throw new SetupError(`Could not get the snapshot of ${day}. Days without reading have none.\n\n${output.trim()}`);

    const { progress } = JSON.parse(readFileSync(download, 'utf8'));
    if (!progress) throw new SetupError(`The snapshot of ${day} has no reading progress.`);
    // The same envelope as src/lib/progress-backup.ts in the app.
    const payload = JSON.stringify(progress);
    const sha256 = createHash('sha256').update(payload).digest('hex');
    writeFileSync(target, JSON.stringify({ format: 'avido-progress', version: 1, sha256, payload }, null, 2), { mode: 0o600, flag: 'wx' });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  console.log(`\nSaved ${target}\nOpen it in Ávido with Profile > Import progress`);
}, HELP);
