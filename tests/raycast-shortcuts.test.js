import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildLauncherCommand, LAUNCHER_TARGETS } from '../integrations/raycast/launcher.js';
import { parseArgs } from '../cli/pixlim-cli.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const RAYCAST_DIR = path.join(ROOT_DIR, 'integrations', 'raycast');
const SHORTCUTS_DIR = path.join(ROOT_DIR, 'integrations', 'shortcuts');

/** Returns the list of unquoted `$var` / `${var}` expansions found in non-comment shell lines. */
function findUnquotedExpansions(script) {
  const offenders = [];
  script.split('\n').forEach((line, idx) => {
    if (/^\s*#/.test(line)) return;
    let inDouble = false;
    let inSingle = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '\\' && !inSingle) { i++; continue; }
      if (ch === "'" && !inDouble) { inSingle = !inSingle; continue; }
      if (ch === '"' && !inSingle) { inDouble = !inDouble; continue; }
      if (ch === '$' && !inSingle && !inDouble) {
        const next = line[i + 1];
        if (next && /[A-Za-z_{@*#?0-9]/.test(next)) {
          offenders.push(`line ${idx + 1}: ${line.trim()}`);
          break;
        }
      }
    }
  });
  return offenders;
}

describe('Raycast script command (pixlim-optimize.sh)', () => {
  it('has a bash shebang and valid Raycast metadata headers', async () => {
    const script = await fs.readFile(path.join(RAYCAST_DIR, 'pixlim-optimize.sh'), 'utf8');
    assert.match(script, /^#!\/(usr\/bin\/env bash|bin\/bash)\n/);
    assert.match(script, /^# @raycast\.schemaVersion 1$/m);
    assert.match(script, /^# @raycast\.title .+$/m);
    const mode = script.match(/^# @raycast\.mode (\S+)$/m);
    assert.ok(mode, 'missing @raycast.mode');
    assert.ok(['silent', 'compact', 'fullOutput', 'inline'].includes(mode[1]), `invalid mode ${mode[1]}`);

    const arg1 = script.match(/^# @raycast\.argument1 (\{.*\})$/m);
    assert.ok(arg1, 'missing @raycast.argument1');
    const parsed = JSON.parse(arg1[1]);
    assert.equal(parsed.type, 'text');
    assert.equal(typeof parsed.placeholder, 'string');
  });

  it('invokes cli/pixlim-cli.js with the supported flags and -- before input path', async () => {
    const script = await fs.readFile(path.join(RAYCAST_DIR, 'pixlim-optimize.sh'), 'utf8');
    assert.match(script, /pixlim-cli\.js/);
    assert.match(script, /--format/);
    assert.match(script, /--quality/);
    assert.match(script, /--\s+"\$\{INPUT_PATH\}"/);
  });

  it('quotes every shell variable expansion', async () => {
    const script = await fs.readFile(path.join(RAYCAST_DIR, 'pixlim-optimize.sh'), 'utf8');
    assert.deepEqual(findUnquotedExpansions(script), []);
    assert.match(script, /set -euo pipefail/);
  });

  it('quote checker detects unquoted expansions (self-test)', () => {
    assert.equal(findUnquotedExpansions('node cli.js $1').length, 1);
    assert.equal(findUnquotedExpansions('node cli.js "$1"').length, 0);
  });
});

describe('Alfred workflow (alfred-workflow.json)', () => {
  it('is valid JSON with bundleid, name and a keyword trigger', async () => {
    const wf = JSON.parse(await fs.readFile(path.join(RAYCAST_DIR, 'alfred-workflow.json'), 'utf8'));
    assert.match(wf.bundleid, /^[a-z0-9]+(\.[a-z0-9-]+)+$/i);
    assert.equal(typeof wf.name, 'string');
    assert.ok(wf.name.length > 0);

    const keyword = wf.objects?.find((o) => o.type === 'alfred.workflow.input.keyword');
    assert.ok(keyword, 'must have a keyword trigger object');
    assert.equal(typeof keyword.config.keyword, 'string');
    assert.ok(keyword.config.keyword.length > 0);

    const action = wf.objects.find((o) => o.type === 'alfred.workflow.action.script');
    assert.ok(action, 'must have a script action');
    assert.match(action.config.script, /pixlim-cli\.js/);
    assert.match(action.config.script, /"\$\{?query\}?"|"\{query\}"/);

    const connected = wf.connections?.[keyword.uid]?.some((c) => c.destinationuid === action.uid);
    assert.ok(connected, 'keyword must connect to the script action');
  });
});

describe('Apple Shortcuts recipe (pixlim-shortcut.json)', () => {
  it('defines input images, format/quality parameters and the CLI invocation', async () => {
    const sc = JSON.parse(await fs.readFile(path.join(SHORTCUTS_DIR, 'pixlim-shortcut.json'), 'utf8'));
    assert.equal(typeof sc.name, 'string');
    assert.ok(sc.input?.types?.includes('public.image'));
    assert.ok(sc.input?.acceptsMultiple === true);

    const params = Object.fromEntries(sc.parameters.map((p) => [p.name, p]));
    assert.ok(params.format?.options?.includes('webp'));
    assert.ok(params.format.options.includes('avif'));
    assert.equal(typeof params.quality?.default, 'number');
    assert.ok(params.quality.min >= 1 && params.quality.max <= 100);

    assert.ok(Array.isArray(sc.steps) && sc.steps.length >= 3);
    for (const step of sc.steps) {
      assert.equal(typeof step.action, 'string');
    }
    const shell = sc.steps.find((s) => s.action === 'is.workflow.actions.runshellscript');
    assert.ok(shell, 'must have a run shell script step');
    assert.match(shell.parameters.script, /pixlim-cli\.js/);
    assert.match(shell.parameters.script, /--format/);
    assert.match(shell.parameters.script, /--quality/);
  });
});

describe('launcher.js buildLauncherCommand', () => {
  it('exposes raycast, alfred and shortcuts targets', () => {
    assert.deepEqual([...LAUNCHER_TARGETS].sort(), ['alfred', 'raycast', 'shortcuts']);
  });

  it('builds a CLI invocation for each target with defaults', () => {
    for (const target of LAUNCHER_TARGETS) {
      const cmd = buildLauncherCommand('/tmp/photo.png', { target });
      assert.equal(cmd.target, target);
      assert.equal(cmd.command, 'node');
      assert.match(cmd.args[0], /pixlim-cli\.js$/);
      assert.deepEqual(cmd.args.slice(1, 6), ['--format', 'webp', '--quality', '82', '--']);
      assert.equal(cmd.args[6], '/tmp/photo.png');
      assert.equal(typeof cmd.commandLine, 'string');
    }
  });

  it('defaults to the raycast target', () => {
    assert.equal(buildLauncherCommand('/tmp/a.jpg').target, 'raycast');
  });

  it('normalizes jpg to jpeg and honours quality', () => {
    const cmd = buildLauncherCommand('/tmp/a.jpg', { target: 'alfred', format: 'JPG', quality: 70 });
    assert.deepEqual(cmd.args.slice(1, 6), ['--format', 'jpeg', '--quality', '70', '--']);
    assert.equal(cmd.args[6], '/tmp/a.jpg');
  });

  it('shell-quotes paths with spaces and metacharacters in commandLine', () => {
    const cmd = buildLauncherCommand("/tmp/my pic's $(x).png", { target: 'shortcuts' });
    assert.equal(cmd.args[5], '--');
    assert.equal(cmd.args[6], "/tmp/my pic's $(x).png");
    assert.ok(cmd.commandLine.includes(`'--' '/tmp/my pic'\\''s $(x).png'`));
  });

  it('places -- before filePath so filenames starting with - are parsed safely', () => {
    const cmd = buildLauncherCommand('-leading-dash.png', { format: 'avif', quality: 75 });
    assert.deepEqual(cmd.args.slice(1), ['--format', 'avif', '--quality', '75', '--', '-leading-dash.png']);
    const parsed = parseArgs(cmd.args.slice(1));
    assert.deepEqual(parsed.inputs, ['-leading-dash.png']);
    assert.equal(parsed.flags.format, 'avif');
    assert.equal(parsed.flags.quality, 75);
  });

  it('rejects invalid formats, qualities, targets and empty paths', () => {
    assert.throws(() => buildLauncherCommand('/tmp/a.png', { format: 'gif' }), /Unsupported format/);
    assert.throws(() => buildLauncherCommand('/tmp/a.png', { quality: 0 }), /Invalid quality/);
    assert.throws(() => buildLauncherCommand('/tmp/a.png', { quality: 101 }), /Invalid quality/);
    assert.throws(() => buildLauncherCommand('/tmp/a.png', { target: 'spotlight' }), /Unsupported target/);
    assert.throws(() => buildLauncherCommand(''), /non-empty/);
    assert.throws(() => buildLauncherCommand('   '), /non-empty/);
    assert.throws(() => buildLauncherCommand(undefined), /non-empty/);
  });
});

describe('documentation', () => {
  it('ships READMEs for both integrations', async () => {
    for (const p of [path.join(RAYCAST_DIR, 'README.md'), path.join(SHORTCUTS_DIR, 'README.md')]) {
      const text = await fs.readFile(p, 'utf8');
      assert.ok(text.length > 200, `${p} too short`);
      assert.match(text, /pixlim/i);
    }
  });
});
