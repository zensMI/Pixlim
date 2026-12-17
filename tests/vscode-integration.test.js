import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseArgs } from '../cli/pixlim-cli.js';
import { buildCliArgs, SUPPORTED_FORMATS } from '../integrations/vscode/cli-args.js';
import { activate, deactivate, resolveCliCommand } from '../integrations/vscode/extension.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const VSCODE_DIR = path.join(ROOT_DIR, 'integrations', 'vscode');

describe('VS Code extension manifest (integrations/vscode/package.json)', () => {
  it('is valid JSON with required commands, explorer/context menus, and configuration properties', async () => {
    const raw = await fs.readFile(path.join(VSCODE_DIR, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw);

    assert.equal(typeof pkg.name, 'string');
    assert.ok(pkg.name.length > 0);
    assert.equal(pkg.main, './extension.js');
    assert.notEqual(pkg.type, 'module', 'VS Code ^1.85.0 requires CommonJS entrypoint without type: module');
    assert.ok(pkg.engines?.vscode);

    const commands = pkg.contributes?.commands;
    assert.ok(Array.isArray(commands) && commands.length >= 1, 'contributes.commands must be a non-empty array');
    const commandIds = new Set(commands.map((c) => c.command));
    assert.ok(commandIds.has('pixlim.optimizeImage'), 'must declare pixlim.optimizeImage command');

    const explorerMenus = pkg.contributes?.menus?.['explorer/context'];
    assert.ok(
      Array.isArray(explorerMenus) && explorerMenus.length >= 1,
      'contributes.menus["explorer/context"] must be a non-empty array'
    );
    for (const entry of explorerMenus) {
      assert.ok(commandIds.has(entry.command), `menu command ${entry.command} must exist in contributes.commands`);
      assert.equal(typeof entry.when, 'string');
    }

    const props = pkg.contributes?.configuration?.properties;
    assert.ok(props && typeof props === 'object', 'contributes.configuration.properties must exist');
    assert.equal(props['pixlim.format']?.type, 'string');
    assert.deepEqual(props['pixlim.format']?.enum, ['webp', 'avif', 'jpeg', 'png', 'original']);
    assert.equal(props['pixlim.format']?.default, 'webp');

    assert.equal(props['pixlim.quality']?.type, 'number');
    assert.equal(props['pixlim.quality']?.default, 82);

    assert.equal(props['pixlim.cliPath']?.type, 'string');
    assert.ok('default' in props['pixlim.cliPath']);
  });

  it('includes README.md documenting commands and settings', async () => {
    const readme = await fs.readFile(path.join(VSCODE_DIR, 'README.md'), 'utf8');
    assert.match(readme, /pixlim\.format/);
    assert.match(readme, /pixlim\.quality/);
    assert.match(readme, /pixlim\.cliPath/);
  });
});

describe('buildCliArgs helper (integrations/vscode/cli-args.js)', () => {
  it('produces exact CLI argument array for cli/pixlim-cli.js with defaults', () => {
    const args = buildCliArgs('/workspace/assets/hero.png');
    assert.deepEqual(args, [
      '/workspace/assets/hero.png',
      '--format',
      'webp',
      '--quality',
      '82'
    ]);

    const parsed = parseArgs(args);
    assert.deepEqual(parsed.inputs, ['/workspace/assets/hero.png']);
    assert.equal(parsed.flags.format, 'webp');
    assert.equal(parsed.flags.quality, 82);
  });

  it('builds optional CLI flags and normalizes jpg alias to jpeg', () => {
    const args = buildCliArgs('/workspace/photos', {
      format: 'JPG',
      quality: 75,
      target: '300kb',
      maxWidth: 1600,
      maxHeight: 1200,
      overwrite: true,
      recursive: true,
      suffix: '-min',
      outDir: '/workspace/dist',
      json: true
    });

    assert.deepEqual(args, [
      '/workspace/photos',
      '--format',
      'jpeg',
      '--quality',
      '75',
      '--target',
      '300kb',
      '--max-width',
      '1600',
      '--max-height',
      '1200',
      '--output',
      '/workspace/dist',
      '--suffix',
      '-min',
      '--overwrite',
      '--recursive',
      '--json'
    ]);

    const parsed = parseArgs(args);
    assert.deepEqual(parsed.inputs, ['/workspace/photos']);
    assert.equal(parsed.flags.format, 'jpeg');
    assert.equal(parsed.flags.quality, 75);
    assert.equal(parsed.flags.target, '300kb');
    assert.equal(parsed.flags.maxWidth, 1600);
    assert.equal(parsed.flags.maxHeight, 1200);
    assert.equal(parsed.flags.outDir, '/workspace/dist');
    assert.equal(parsed.flags.suffix, '-min');
    assert.equal(parsed.flags.overwrite, true);
    assert.equal(parsed.flags.recursive, true);
    assert.equal(parsed.flags.json, true);
  });

  it('rejects unsupported formats, invalid quality, and empty file paths', () => {
    assert.ok(SUPPORTED_FORMATS.includes('webp'));
    assert.throws(() => buildCliArgs('/img/a.png', { format: 'tga' }), /Unsupported format/);
    assert.throws(() => buildCliArgs('/img/a.png', { format: 'svg' }), /Unsupported format/);
    assert.throws(() => buildCliArgs('/img/a.png', { format: '' }), /Unsupported format/);
    assert.throws(() => buildCliArgs('/img/a.png', { quality: 0 }), /quality/i);
    assert.throws(() => buildCliArgs('/img/a.png', { quality: 101 }), /quality/i);
    assert.throws(() => buildCliArgs('', { format: 'webp' }), /filePath/i);
  });
});

describe('VS Code extension runtime (integrations/vscode/extension.js)', () => {
  it('resolves JS cliPath via node executable and binary cliPath directly', () => {
    const jsCmd = resolveCliCommand('/path/to/cli/pixlim-cli.js', ['/img/a.png', '--format', 'webp']);
    assert.equal(jsCmd.command, process.execPath);
    assert.deepEqual(jsCmd.args, ['/path/to/cli/pixlim-cli.js', '/img/a.png', '--format', 'webp']);

    const binCmd = resolveCliCommand('pixlim', ['/img/a.png', '--format', 'webp']);
    assert.equal(binCmd.command, 'pixlim');
    assert.deepEqual(binCmd.args, ['/img/a.png', '--format', 'webp']);
  });

  it('activates, registers commands, and executes CLI runner with VS Code configuration', async () => {
    const registered = new Map();
    const infoMessages = [];
    const errorMessages = [];
    const execCalls = [];

    const mockVscode = {
      commands: {
        registerCommand(id, handler) {
          registered.set(id, handler);
          return { dispose() { registered.delete(id); } };
        }
      },
      workspace: {
        getConfiguration(section) {
          assert.equal(section, 'pixlim');
          const values = {
            format: 'avif',
            quality: 78,
            cliPath: 'pixlim',
            target: '250kb',
            overwrite: false,
            suffix: '-otimizada'
          };
          return {
            get: (key, fallback) => (key in values ? values[key] : fallback)
          };
        }
      },
      window: {
        activeTextEditor: null,
        showInformationMessage: (msg) => infoMessages.push(msg),
        showErrorMessage: (msg) => errorMessages.push(msg)
      }
    };

    const mockRunner = async (command, args) => {
      execCalls.push({ command, args });
      return {
        stdout: JSON.stringify({
          adapter: 'sharp',
          count: 1,
          results: [
            {
              inputPath: '/repo/logo.png',
              outputPath: '/repo/logo-otimizada.avif',
              originalBytes: 10000,
              outputBytes: 2500,
              savingsPct: 75
            }
          ]
        }),
        stderr: ''
      };
    };

    const context = { subscriptions: [] };
    await activate(context, { vscodeApi: mockVscode, runProcess: mockRunner });

    assert.ok(registered.has('pixlim.optimizeImage'));
    assert.ok(registered.has('pixlim.optimizeFolder'));
    assert.equal(context.subscriptions.length, 2);

    await registered.get('pixlim.optimizeImage')({ fsPath: '/repo/logo.png' });

    assert.equal(execCalls.length, 1);
    assert.equal(execCalls[0].command, 'pixlim');
    assert.deepEqual(execCalls[0].args, [
      '/repo/logo.png',
      '--format',
      'avif',
      '--quality',
      '78',
      '--target',
      '250kb',
      '--json'
    ]);
    assert.equal(errorMessages.length, 0);
    assert.equal(infoMessages.length, 1);
    assert.match(infoMessages[0], /75%/);

    await registered.get('pixlim.optimizeFolder')({ fsPath: '/repo/images' });
    assert.equal(execCalls.length, 2);
    assert.ok(execCalls[1].args.includes('--recursive'));

    deactivate();
  });

  it('reports CLI execution errors via window.showErrorMessage', async () => {
    const registered = new Map();
    const errorMessages = [];
    const mockVscode = {
      commands: {
        registerCommand: (id, handler) => {
          registered.set(id, handler);
          return { dispose() {} };
        }
      },
      workspace: {
        getConfiguration: () => ({ get: (_k, fallback) => fallback })
      },
      window: {
        showInformationMessage: () => {},
        showErrorMessage: (msg) => errorMessages.push(msg)
      }
    };

    await activate({ subscriptions: [] }, {
      vscodeApi: mockVscode,
      runProcess: async () => {
        throw new Error('pixlim binary not found');
      }
    });

    await registered.get('pixlim.optimizeImage')({ fsPath: '/repo/logo.png' });
    assert.equal(errorMessages.length, 1);
    assert.match(errorMessages[0], /pixlim binary not found/);
  });
});
