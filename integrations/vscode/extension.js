const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { buildCliArgs } = require('./cli-args.js');

const execFileAsync = promisify(execFile);

/**
 * Resolve executable command and arguments, invoking .js/.mjs CLI scripts via Node.
 */
function resolveCliCommand(cliPath, args) {
  const resolved = typeof cliPath === 'string' && cliPath.trim() ? cliPath.trim() : 'pixlim';
  if (/\.(?:m?js|cjs)$/i.test(resolved)) {
    return {
      command: process.execPath,
      args: [resolved, ...args]
    };
  }
  return {
    command: resolved,
    args
  };
}

/**
 * Read Pixlim extension settings from VS Code workspace configuration.
 */
function readExtensionConfig(vscode) {
  const cfg = vscode.workspace?.getConfiguration?.('pixlim');
  return {
    format: cfg?.get?.('format', 'webp') ?? 'webp',
    quality: cfg?.get?.('quality', 82) ?? 82,
    cliPath: cfg?.get?.('cliPath', 'pixlim') ?? 'pixlim',
    target: cfg?.get?.('target', '') ?? '',
    overwrite: Boolean(cfg?.get?.('overwrite', false)),
    suffix: cfg?.get?.('suffix', '-otimizada') ?? '-otimizada'
  };
}

function formatSummaryMessage(stdout) {
  try {
    const parsed = JSON.parse(stdout);
    const results = Array.isArray(parsed.results) ? parsed.results : [];
    if (results.length === 0) {
      return 'Pixlim: no supported images found.';
    }
    if (results.length === 1) {
      const r = results[0];
      return `Pixlim optimized 1 image (${r.originalBytes}B -> ${r.outputBytes}B, ${r.savingsPct}% saved).`;
    }
    const totalIn = results.reduce((sum, r) => sum + (r.originalBytes || 0), 0);
    const totalOut = results.reduce((sum, r) => sum + (r.outputBytes || 0), 0);
    const pct = totalIn > 0 ? Number((((totalIn - totalOut) / totalIn) * 100).toFixed(1)) : 0;
    return `Pixlim optimized ${results.length} images (${totalIn}B -> ${totalOut}B, ${pct}% saved).`;
  } catch {
    return 'Pixlim optimization complete.';
  }
}

/**
 * Run Pixlim CLI on a selected file or folder URI.
 */
async function optimizeResource(uri, { vscode, runProcess = defaultRunProcess, recursive = false } = {}) {
  const targetPath = uri?.fsPath || vscode?.window?.activeTextEditor?.document?.uri?.fsPath;
  if (!targetPath) {
    vscode?.window?.showInformationMessage?.('Pixlim: select an image file or folder to optimize.');
    return null;
  }

  try {
    const settings = readExtensionConfig(vscode);
    const cliArgs = buildCliArgs(targetPath, {
      ...settings,
      recursive,
      json: true
    });
    const { command, args } = resolveCliCommand(settings.cliPath, cliArgs);
    const { stdout } = await runProcess(command, args);
    const message = formatSummaryMessage(stdout);
    vscode?.window?.showInformationMessage?.(message);
    return { command, args, stdout, message };
  } catch (err) {
    vscode?.window?.showErrorMessage?.(`Pixlim error: ${err.message}`);
    return null;
  }
}

async function defaultRunProcess(command, args) {
  return execFileAsync(command, args, { maxBuffer: 10 * 1024 * 1024 });
}

async function loadVscode() {
  try {
    return require('vscode');
  } catch {
    return null;
  }
}

/**
 * VS Code extension activation entrypoint.
 */
async function activate(context, { vscodeApi = null, runProcess = defaultRunProcess } = {}) {
  const vscode = vscodeApi || (await loadVscode());
  if (!vscode?.commands?.registerCommand) {
    return;
  }

  const optimizeImageDisposable = vscode.commands.registerCommand('pixlim.optimizeImage', (uri) =>
    optimizeResource(uri, { vscode, runProcess, recursive: false })
  );

  const optimizeFolderDisposable = vscode.commands.registerCommand('pixlim.optimizeFolder', (uri) =>
    optimizeResource(uri, { vscode, runProcess, recursive: true })
  );

  context?.subscriptions?.push?.(optimizeImageDisposable, optimizeFolderDisposable);
}

/**
 * VS Code extension deactivation hook.
 */
function deactivate() {}

module.exports = {
  resolveCliCommand,
  readExtensionConfig,
  optimizeResource,
  activate,
  deactivate
};
