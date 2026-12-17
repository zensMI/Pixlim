function escapeDesktopExecArg(value) {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/`/g, '\\`')
    .replace(/%/g, '%%');
  return `"${escaped}"`;
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

const GENERATORS = {
  linux(cliPath) {
    const content = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Comprimir com Pixlim',
      `Exec=${escapeDesktopExecArg(cliPath)} %F`,
      'MimeType=image/png;image/jpeg;image/webp;image/avif;image/gif;',
      'Terminal=false',
      'Categories=Graphics;'
    ].join('\n') + '\n';

    return {
      platform: 'linux',
      filename: 'pixlim-compress.desktop',
      content
    };
  },

  windows(cliPath) {
    if (cliPath.includes('"')) {
      throw new Error('Invalid cliPath: double quotes are not allowed in Windows paths');
    }
    const escaped = cliPath.replace(/\\/g, '\\\\');
    const content = [
      'Windows Registry Editor Version 5.00',
      '',
      '[HKEY_CLASSES_ROOT\\SystemFileAssociations\\image\\shell\\Pixlim]',
      '"MUIVerb"="Comprimir com Pixlim"',
      '',
      '[HKEY_CLASSES_ROOT\\SystemFileAssociations\\image\\shell\\Pixlim\\command]',
      `@="\\"${escaped}\\" \\"%1\\""`
    ].join('\r\n') + '\r\n';

    return {
      platform: 'windows',
      filename: 'pixlim-context-menu.reg',
      content
    };
  },

  macos(cliPath) {
    const workflowInfo = {
      workflowType: 'Quick Action',
      name: 'Comprimir com Pixlim',
      installPath: '~/Library/Services/Comprimir com Pixlim.workflow',
      receives: ['public.image'],
      shell: '/bin/zsh',
      passInput: 'as arguments',
      script: `${shellQuote(cliPath)} "$@"`
    };

    return {
      platform: 'macos',
      filename: 'pixlim-quick-action.workflow.json',
      content: JSON.stringify(workflowInfo, null, 2) + '\n'
    };
  }
};

/**
 * Generates an OS-specific context menu integration artifact for Pixlim.
 * @param {'linux'|'windows'|'macos'} platform
 * @param {string} cliPath
 * @returns {{ platform: string, filename: string, content: string }}
 */
export function generateContextMenuScript(platform, cliPath) {
  const normalizedPlatform = typeof platform === 'string' ? platform.trim().toLowerCase() : '';
  const generator = GENERATORS[normalizedPlatform];
  if (!generator) {
    throw new Error(`Unsupported platform: ${String(platform)}`);
  }

  if (typeof cliPath !== 'string' || cliPath.trim().length === 0) {
    throw new Error('Invalid cliPath: must be a non-empty string');
  }
  if (/[\r\n\0]/.test(cliPath)) {
    throw new Error('Invalid cliPath: control characters are not allowed');
  }

  return generator(cliPath.trim());
}
