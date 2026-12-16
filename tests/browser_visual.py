"""Run with python tests/browser_visual.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from os import environ
from shutil import which
from threading import Thread
from playwright.sync_api import sync_playwright

handler = partial(SimpleHTTPRequestHandler, directory=environ.get("PIXLIM_TEST_ROOT", str(Path(__file__).resolve().parents[1])))
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=which("chromium"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("pageerror", lambda error: print(error, flush=True))
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.wait_for_function("!!navigator.serviceWorker.controller")
    page.context.set_offline(True)
    page.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    page.evaluate("""async () => {
        window.auditJobs = 0;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, ...rest) {
            if (message.action === 'visual-audit') window.auditJobs++;
            return post.call(this, message, ...rest);
        };
        const canvas = document.createElement('canvas');
        canvas.width = 1200;
        canvas.height = 600;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, 600, 600);
        ctx.fillStyle = '#fff';
        ctx.fillRect(600, 0, 600, 600);
        const list = new DataTransfer();
        list.items.add(new File([await new Promise(resolve => canvas.toBlob(resolve))], 'grid.png', {type:'image/png'}));
        const input = document.getElementById('file-input');
        input.files = list.files;
        input.dispatchEvent(new Event('change'));
    }""")
    page.wait_for_selector('#download-btn:enabled')
    page.click('.image-analysis summary')
    page.wait_for_function("!document.getElementById('visual-status').textContent.includes('Calculando') && document.getElementById('visual-status').textContent")
    assert page.is_visible('#visual-audit'), page.inner_text('#visual-status')
    assert page.evaluate('window.auditJobs') == 1
    assert '2 cores RGB' in page.inner_text('.visual-charts')
    assert '1.00 bits/pixel' in page.inner_text('.visual-charts')
    assert 'PSNR' in page.inner_text('#visual-status')
    assert '3G' in page.inner_text('#visual-health')
    assert 'horizontal' in page.input_value('#visual-alt')
    page.click('#visual-copy-name')
    name = page.evaluate('navigator.clipboard.readText()')
    assert name == page.inner_text('#visual-name') and '1200x600.' in name and 'grid' not in name, name
    page.fill('#visual-alt', 'Duas faixas verticais de mesmo tamanho')
    page.click('#visual-copy-alt')
    assert page.evaluate('navigator.clipboard.readText()') == page.input_value('#visual-alt')
    page.select_option('#visual-channel', 'luma')
    assert page.evaluate("document.querySelector('#visual-original').getContext('2d').getImageData(0,0,512,220).data.some(v => v)")
    page.select_option('#visual-count', '10')
    page.click('#visual-css')
    assert '--color-1' in page.evaluate('navigator.clipboard.readText()')
    page.click('#visual-json')
    colors = page.evaluate('navigator.clipboard.readText().then(JSON.parse)')
    assert len(colors) <= 10 and 'hsl' in colors[0]
    page.click('#pixel-panel summary')
    page.select_option('#pixel-zoom', '.25')
    page.wait_for_function("document.querySelector('#pixel-canvas').width === 300")
    canvas = page.locator('#pixel-canvas')
    canvas.click(position={'x': 50, 'y': 20})
    canvas.click(position={'x': 200, 'y': 20})
    measure = page.inner_text('#pixel-measure')
    assert '600.00 px' in measure and '21:1' in measure and 'AAA' in measure, measure
    assert '#ffffff' in page.inner_text('#pixel-info').lower()
    page.click('#pixel-clear')
    page.select_option('#pixel-zoom', '8')
    page.select_option('#pixel-block', '16')
    page.locator('#pixel-view').evaluate('(view) => view.scrollLeft = 5000')
    canvas.click(position={'x': 48, 'y': 20})
    assert '#ffffff' in page.inner_text('#pixel-info').lower(), page.inner_text('#pixel-info')
    page.select_option('#pixel-zoom', '1')
    page.select_option('#pixel-block', '0')
    page.locator('#pixel-view').evaluate('(view) => view.scrollLeft = 0')
    page.select_option('#pixel-mode', 'a')
    assert canvas.evaluate("c => c.getContext('2d').getImageData(4,4,1,1).data[0]") == 255
    page.select_option('#pixel-mode', 'clip')
    assert canvas.evaluate("c => c.getContext('2d').getImageData(4,4,1,1).data[2]") == 255
    page.select_option('#pixel-mode', '10')
    for ext in ('md', 'csv'):
        with page.expect_download() as event:
            page.click('#visual-' + ext)
        report = event.value.path().read_text()
        assert 'SSIM' in report and 'Saúde web' in report
    page.select_option('#output-format', 'image/png')
    page.wait_for_function("window.auditJobs >= 2 && document.getElementById('visual-status').textContent.includes('PSNR ∞')", timeout=5000)
    assert 'SSIM 1.0000' in page.inner_text('#visual-status')
    for fixture, payload in [('qr.png', 'Pixlim <b>local</b>'), ('code128.png', 'PIXLIM2026')]:
        page.wait_for_selector('#download-btn:enabled')
        page.set_input_files('#file-input', Path(__file__).parent/'fixtures'/fixture)
        page.wait_for_function("value => document.querySelector('#visual-codes').textContent.includes(value)", arg=payload, timeout=8000)
        assert page.is_visible('#visual-codes')
        assert not page.locator('#visual-codes *').count()
    assert not errors, errors
    browser.close()
    server.shutdown()
