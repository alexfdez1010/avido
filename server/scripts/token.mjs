// Replaces the access token. Every device has to be connected again with the new one.
import { createToken, hasToken, login, run, saveToken, SetupError, showToken, wrangler } from './cli.mjs';

const HELP = `npm run token -- [options]

  --token-file <path>  Save the token in a file only you can read, instead of showing it
  --config <file>      Use another Wrangler configuration file from this folder
  --env <name>         Use a Wrangler environment`;

await run(async (options) => {
  await login(options);
  if (!hasToken(options)) throw new SetupError('There is no server to change yet. Create it with: npm run setup');

  const { token, hash } = createToken();
  const discardToken = saveToken(options, token);
  const { ok, output } = wrangler(options, ['secret', 'put', 'TOKEN_HASH'], { capture: true, input: hash });
  if (!ok) {
    discardToken();
    throw new SetupError(`Could not change the token. The old one still works.\n\n${output.trim()}`);
  }
  console.log('\nToken replaced. The old one stops working within a few seconds\n');
  showToken(options, token);
}, HELP);
