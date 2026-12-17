import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  HOOK_NAMES,
  PluginHookError,
  createPluginRegistry
} from '../src/core/plugin-hooks.js';

import {
  DEFAULT_WHITELABEL_FEATURES,
  DEFAULT_WHITELABEL_TOKENS,
  parseWhitelabelConfig,
  applyWhitelabelVars
} from '../src/core/whitelabel.js';

describe('plugin-hooks registry', () => {
  it('registers, lists in priority order, and unregisters plugins', () => {
    const registry = createPluginRegistry();

    registry.register({
      name: 'late-plugin',
      priority: 50,
      hooks: { beforeEncode: (p) => p }
    });
    registry.register({
      name: 'first-plugin',
      priority: 10,
      hooks: { afterDecode: (p) => p }
    });
    registry.register({
      name: 'tie-second',
      priority: 50,
      hooks: { afterExport: () => {} }
    });
    registry.register({
      name: 'default-priority',
      hooks: { beforeResize: (p) => p }
    });

    const listed = registry.list();
    assert.deepEqual(
      listed.map((p) => p.name),
      ['first-plugin', 'late-plugin', 'tie-second', 'default-priority']
    );
    assert.deepEqual(listed[0].hooks, ['afterDecode']);
    assert.equal(listed[3].priority, 100);

    assert.equal(registry.unregister('late-plugin'), true);
    assert.equal(registry.unregister('missing-plugin'), false);
    assert.deepEqual(
      registry.list().map((p) => p.name),
      ['first-plugin', 'tie-second', 'default-priority']
    );
  });

  it('rejects invalid plugin registrations and duplicate names', () => {
    const registry = createPluginRegistry();

    assert.throws(() => registry.register(null), /Plugin must be an object/);
    assert.throws(() => registry.register({ name: '   ' }), /non-empty name/);
    assert.throws(
      () => registry.register({ name: 'bad-prio', priority: Number.NaN, hooks: {} }),
      /finite number/
    );
    assert.throws(
      () => registry.register({ name: 'bad-hook', hooks: { unknownHook: () => {} } }),
      /Unsupported hook/
    );
    assert.throws(
      () => registry.register({ name: 'bad-fn', hooks: { beforeEncode: 'not-a-fn' } }),
      /must be a function/
    );

    registry.register({ name: 'unique', hooks: { beforeEncode: (x) => x } });
    assert.throws(
      () => registry.register({ name: 'unique', hooks: { beforeEncode: (x) => x } }),
      /already registered/
    );
  });

  it('runs async hooks across all supported lifecycle phases in deterministic priority order', async () => {
    assert.deepEqual(HOOK_NAMES, ['afterDecode', 'beforeEncode', 'beforeResize', 'afterExport']);

    const registry = createPluginRegistry();
    const trace = [];

    registry.register({
      name: 'p-20',
      priority: 20,
      hooks: {
        afterDecode: async (payload, ctx) => {
          trace.push(`afterDecode:${ctx.pluginName}`);
          return { ...payload, steps: [...payload.steps, '20'] };
        },
        beforeResize: (payload) => ({ ...payload, width: payload.width - 10 }),
        beforeEncode: (payload) => ({ ...payload, quality: payload.quality - 5 }),
        afterExport: async (payload) => {
          trace.push(`afterExport:${payload.filename}`);
        }
      }
    });

    registry.register({
      name: 'p-5',
      priority: 5,
      hooks: {
        afterDecode: (payload, ctx) => {
          trace.push(`afterDecode:${ctx.pluginName}`);
          return { ...payload, steps: [...payload.steps, '5'] };
        },
        beforeResize: (payload) => ({ ...payload, width: Math.round(payload.width / 2) }),
        beforeEncode: async (payload) => ({ ...payload, quality: payload.quality + 10 })
      }
    });

    registry.register({
      name: 'disabled-plugin',
      priority: 1,
      enabled: false,
      hooks: {
        afterDecode: () => {
          throw new Error('should not execute');
        }
      }
    });

    const decoded = await registry.runHook(
      'afterDecode',
      { steps: [], width: 1000, quality: 80, filename: 'photo.webp' },
      { jobId: 'job-1' }
    );
    assert.deepEqual(decoded.steps, ['5', '20']);
    assert.deepEqual(trace, ['afterDecode:p-5', 'afterDecode:p-20']);

    const resized = await registry.runHook('beforeResize', decoded);
    assert.equal(resized.width, 490);

    const encoded = await registry.runHook('beforeEncode', resized);
    assert.equal(encoded.quality, 85);

    const exported = await registry.runHook('afterExport', encoded);
    assert.equal(exported.filename, 'photo.webp');
    assert.deepEqual(trace, ['afterDecode:p-5', 'afterDecode:p-20', 'afterExport:photo.webp']);
  });

  it('propagates hook errors with clear plugin/hook context by default', async () => {
    const registry = createPluginRegistry();
    const rootCause = new Error('codec buffer overflow');

    registry.register({
      name: 'exploding-plugin',
      priority: 1,
      hooks: {
        beforeEncode: async () => {
          throw rootCause;
        }
      }
    });

    await assert.rejects(
      () => registry.runHook('beforeEncode', { bytes: 10 }),
      (err) => {
        assert.ok(err instanceof PluginHookError);
        assert.equal(err.pluginName, 'exploding-plugin');
        assert.equal(err.hookName, 'beforeEncode');
        assert.equal(err.cause, rootCause);
        assert.match(err.message, /exploding-plugin/);
        assert.match(err.message, /beforeEncode/);
        assert.match(err.message, /codec buffer overflow/);
        return true;
      }
    );

    await assert.rejects(
      () => registry.runHook('nonexistentHook', {}),
      /Unsupported hook/
    );
  });

  it('supports error isolation without dropping payload or subsequent plugins', async () => {
    const captured = [];
    const registry = createPluginRegistry({
      isolateErrors: true,
      onError: (err) => captured.push(err)
    });

    registry.register({
      name: 'first',
      priority: 1,
      hooks: {
        beforeEncode: (p) => ({ ...p, trace: [...p.trace, 'first'] })
      }
    });
    registry.register({
      name: 'faulty',
      priority: 2,
      hooks: {
        beforeEncode: () => {
          throw new Error('unexpected failure');
        }
      }
    });
    registry.register({
      name: 'third',
      priority: 3,
      hooks: {
        beforeEncode: (p) => ({ ...p, trace: [...p.trace, 'third'] })
      }
    });

    const contextErrors = [];
    const result = await registry.runHook(
      'beforeEncode',
      { trace: [] },
      { errors: contextErrors }
    );

    assert.deepEqual(result.trace, ['first', 'third']);
    assert.equal(captured.length, 1);
    assert.equal(contextErrors.length, 1);
    assert.equal(contextErrors[0].pluginName, 'faulty');
    assert.equal(contextErrors[0].hookName, 'beforeEncode');
  });
});

describe('whitelabel configuration & CSS tokens', () => {
  it('parses valid JSON and applies safe defaults', () => {
    const emptyConfig = parseWhitelabelConfig('{}');
    assert.equal(emptyConfig.brandName, 'Pixlim');
    assert.equal(emptyConfig.logoUrl, null);
    assert.deepEqual(emptyConfig.tokens, { ...DEFAULT_WHITELABEL_TOKENS });
    assert.deepEqual(emptyConfig.features, { ...DEFAULT_WHITELABEL_FEATURES });

    const custom = parseWhitelabelConfig(
      JSON.stringify({
        brandName: '  Studio Nova  ',
        logoUrl: 'https://cdn.example.com/logo.svg',
        tokens: {
          '--accent': '#38bdf8',
          '--bg': '#0f172a',
          '--fg': '#f8fafc'
        },
        features: {
          plugins: true,
          aiTools: false
        }
      })
    );

    assert.equal(custom.brandName, 'Studio Nova');
    assert.equal(custom.logoUrl, 'https://cdn.example.com/logo.svg');
    assert.equal(custom.tokens['--accent'], '#38bdf8');
    assert.equal(custom.tokens['--bg'], '#0f172a');
    assert.equal(custom.tokens['--fg'], '#f8fafc');
    assert.equal(custom.tokens['--surface'], DEFAULT_WHITELABEL_TOKENS['--surface']);
    assert.equal(custom.features.plugins, true);
    assert.equal(custom.features.aiTools, false);
    assert.equal(custom.features.batchProcessing, true);
  });

  it('accepts safe relative and raster data logo URLs and rejects unsafe schemes', () => {
    assert.equal(
      parseWhitelabelConfig({ logoUrl: '/assets/brand.png' }).logoUrl,
      '/assets/brand.png'
    );
    assert.equal(
      parseWhitelabelConfig({ logoUrl: 'data:image/png;base64,iVBORw0KGgo=' }).logoUrl,
      'data:image/png;base64,iVBORw0KGgo='
    );

    const unsafeUrls = [
      'http://cdn.example.com/logo.png',
      'http://localhost:8080/logo.svg',
      'javascript:alert(1)',
      '  JAVASCRIPT:alert(1)',
      'java\tscript:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'data:image/svg+xml;utf8,<svg onload=alert(1)></svg>',
      'file:///etc/passwd',
      '//evil.example/logo.png'
    ];

    for (const logoUrl of unsafeUrls) {
      assert.throws(
        () => parseWhitelabelConfig({ logoUrl }),
        /logoUrl/i,
        `Expected rejection for ${JSON.stringify(logoUrl)}`
      );
    }
  });

  it('validates brand name, CSS custom property tokens, and feature flags', () => {
    assert.throws(() => parseWhitelabelConfig('not valid json'), /Invalid white-label JSON/);
    assert.throws(() => parseWhitelabelConfig({ brandName: '   ' }), /brandName/);
    assert.throws(() => parseWhitelabelConfig({ brandName: '<script>x</script>' }), /brandName/);

    assert.throws(
      () => parseWhitelabelConfig({ tokens: { color: 'red' } }),
      /CSS custom property/
    );
    assert.throws(
      () => parseWhitelabelConfig({ tokens: { '--accent': '#fff; background: url(x)' } }),
      /Invalid token value/
    );
    assert.throws(
      () => parseWhitelabelConfig({ tokens: { '--bg': 'url(javascript:alert(1))' } }),
      /Invalid token value/
    );
    assert.throws(
      () => parseWhitelabelConfig({ features: { aiTools: 'yes' } }),
      /boolean/
    );
  });

  it('applies CSS custom property tokens to target element and generates CSS text', () => {
    const config = parseWhitelabelConfig({
      brandName: 'Acme Pix',
      tokens: {
        '--accent': '#ec4899',
        '--bg': '#111827',
        '--fg': '#f9fafb'
      }
    });

    const appliedMap = new Map();
    const mockTarget = {
      style: {
        setProperty(name, value) {
          appliedMap.set(name, value);
        }
      }
    };

    const result = applyWhitelabelVars(config, mockTarget);

    assert.equal(appliedMap.get('--accent'), '#ec4899');
    assert.equal(appliedMap.get('--bg'), '#111827');
    assert.equal(appliedMap.get('--fg'), '#f9fafb');
    assert.equal(result.vars['--accent'], '#ec4899');
    assert.match(result.cssText, /:root \{[\s\S]*--accent: #ec4899;/);
    assert.match(result.cssText, /--bg: #111827;/);
    assert.match(result.cssText, /--fg: #f9fafb;/);
  });
});
