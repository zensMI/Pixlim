"""Run with python tests/browser_batch.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

handler = partial(SimpleHTTPRequestHandler, directory=str(Path(__file__).resolve().parents[1]))
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=which("chromium"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("pageerror", lambda error: print(error, flush=True))
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.wait_for_function("!!navigator.serviceWorker.controller")
    page.evaluate("""async () => {
        for (const path of ['meta.js','codec/enc/avif_enc.js','codec/enc/avif_enc.wasm']) {
            const response = await fetch('./public/codecs/avif/' + path);
            if (!response.ok) throw Error(path);
            await response.arrayBuffer();
        }
    }""")
    page.context.set_offline(True)
    page.evaluate("""async () => {
        for (const format of ['png','jpeg']) document.querySelector('#batch-extra-' + format).checked = true;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 48;
        const ctx = canvas.getContext('2d');
        const data = new DataTransfer();
        for (let i = 0; i < 107; i++) {
            ctx.fillStyle = 'rgb(' + i + ',128,200)';
            ctx.fillRect(0,0,48,48);
            if (i === 1) {
                ctx.fillStyle = 'white';
                for (let x = 0; x < 48; x += 4) ctx.fillRect(x,0,2,48);
            }
            const blob = await new Promise(resolve => canvas.toBlob(resolve));
            data.items.add(new File([blob], 'item-' + i + '.png', {type: blob.type}));
        }
        const input = document.querySelector('#file-input');
        input.files = data.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }""")
    page.wait_for_selector('#download-zip-btn:enabled', timeout=90000)
    assert page.locator('.batch-item').count() == 24
    assert page.locator('.batch-item').filter(has_text='Nitidez 0/100 · Pouco detalhe ou desfoque').count() == 23
    assert 'Nitidez 100/100' in page.locator('.batch-item').nth(1).inner_text()
    page.click('#review-prev')
    assert '107/107' in page.inner_text('#review-name')
    page.select_option('#review-mark', 'favorite')
    page.click('#review-next')
    page.keyboard.press('ArrowRight')
    assert '2/107' in page.inner_text('#review-name')
    page.select_option('#batch-review-filter', 'favorite')
    assert page.locator('.batch-item').count() == 1
    page.click('#review-next')
    assert page.input_value('#review-mark') == 'favorite'
    view = page.locator('#comparator')
    before = page.locator('[data-comp-before]')
    after = page.locator('[data-comp-after]')
    page.wait_for_function("document.querySelector('[data-comp-after]').naturalWidth === 48")
    original_url = after.get_attribute('src')
    page.select_option('#comparison-mode', 'horizontal')
    view.scroll_into_view_if_needed()
    box = view.bounding_box()
    view.click(position={"x": 30, "y": box["height"] / 4})
    handle = page.locator('[data-comp-handle]')
    assert abs(int(handle.get_attribute('aria-valuenow')) - 25) <= 1
    view.focus()
    page.keyboard.down('Space')
    assert not after.is_visible()
    page.keyboard.up('Space')
    after.wait_for(state="visible", timeout=3000)
    page.select_option('#comparison-mode', 'pair')
    assert not handle.is_visible()
    assert before.bounding_box()['x'] < after.bounding_box()['x']
    view.hover(position={'x': box['width'] / 4, 'y': box['height'] / 2})
    page.mouse.wheel(0, -400)
    page.wait_for_function("document.querySelector('[data-comp-before]').getBoundingClientRect().width > 90")
    page.mouse.down()
    page.mouse.move(box['x'] + box['width'] / 4 + 10, box['y'] + box['height'] / 2)
    page.mouse.up()
    assert before.get_attribute('style') == after.get_attribute('style')
    page.click('#comparison-rotate')
    assert 'rotate(90deg)' in after.get_attribute('style')
    page.click('#comparison-clean')
    assert not page.locator('#badge-after').is_visible()
    view.dblclick(position={"x": 35, "y": 35})
    assert page.locator('#badge-after').is_visible()
    assert after.bounding_box()['width'] == 48
    assert after.get_attribute('src') == original_url
    page.click('#comparison-grid')
    guide = page.locator('[data-axis="x"]')
    guide.hover(position={'x': 7, 'y': 70})
    page.mouse.down()
    bounds = view.bounding_box()
    page.mouse.move(bounds['x'] + bounds['width'] * .7, bounds['y'] + 70)
    page.mouse.up()
    assert guide.get_attribute('title') == '70%'
    guide.focus()
    page.keyboard.press('ArrowLeft')
    assert guide.get_attribute('title') == '69%'
    page.click('#comparison-loupe')
    view.hover(position={'x': bounds['width'] / 4, 'y': bounds['height'] / 2})
    assert page.locator('.comparison-loupe').is_visible()
    assert page.locator('.comparison-loupe canvas').evaluate_all(
        "(nodes) => nodes.map(c => c.getContext('2d').getImageData(56,56,1,1).data[3])"
    ) == [255, 255]
    page.click('#context-preview summary')
    stage = page.locator('#context-stage')
    stage.locator('img').first.wait_for()
    assert stage.locator('img').evaluate_all('(images) => images.map(i => i.offsetWidth)') == [16, 32, 64, 128]
    assert stage.locator('img').first.get_attribute('src') == original_url
    page.select_option('#context-source', 'input')
    page.wait_for_function("document.querySelector('#context-stage img')?.src === document.querySelector('[data-comp-before]').src")
    page.select_option('#context-mode', 'avatars')
    assert stage.locator('img').last.evaluate('(img) => getComputedStyle(img).borderRadius') == '50%'
    page.select_option('#context-mode', 'social')
    stage.locator('article').first.wait_for()
    assert stage.locator('figcaption').all_text_contents() == ['WhatsApp', 'X / Twitter', 'LinkedIn', 'Discord']
    page.select_option('#context-mode', 'density')
    stage.locator('canvas').first.wait_for()
    assert stage.locator('canvas').evaluate_all('(nodes) => nodes.map(c => [c.width,c.offsetWidth])') == [[160,160],[320,160]]
    page.select_option('#context-mode', 'hero')
    page.fill('#context-width', '1200')
    page.fill('#context-height', '600')
    page.wait_for_function("document.querySelector('#context-stage > div > div')?.style.top === '50%'")
    for mode in ('blog', 'shop', 'feed'):
        page.select_option('#context-mode', mode)
        stage.locator('article img').wait_for()
    page.click('#context-preview summary')
    page.click('#comparison-analysis summary')
    page.evaluate("""async () => {
        const c = document.createElement('canvas');
        c.width = c.height = 48;
        const ctx = c.getContext('2d');
        ctx.drawImage(document.querySelector('[data-comp-before]'), 0, 0);
        ctx.fillStyle = 'white';
        ctx.fillRect(36, 6, 3, 3);
        const file = new File([await new Promise(resolve => c.toBlob(resolve))], 'b.png', {type: 'image/png'});
        const list = new DataTransfer();
        list.items.add(file);
        const input = document.querySelector('#comparison-file');
        input.files = list.files;
        input.dispatchEvent(new Event('change'));
    }""")
    page.wait_for_selector('#comparison-clear:enabled', timeout=5000)
    page.click('#comparison-diff')
    page.wait_for_selector('#comparison-map', timeout=5000)
    assert page.locator('#comparison-heat').is_visible()
    assert 'translate(-' in before.get_attribute('style')
    page.locator('#comparison-map').click(position={'x': 48, 'y': 48})
    assert 'translate(-' not in before.get_attribute('style')
    page.click('#comparison-clear')
    assert after.get_attribute('src') == original_url
    assert not page.locator('#comparison-map').is_visible()
    page.click('#comparison-four')
    page.wait_for_selector('#comparison-four:enabled', timeout=20000)
    formats = page.locator('#comparison-results img').evaluate_all(
        'nodes => Promise.all(nodes.map(async img => (await (await fetch(img.src)).blob()).type))')
    assert formats == ['image/png', 'image/webp', 'image/avif', 'image/jpeg'], (formats, page.inner_text('#comparison-status'))
    assert after.get_attribute('src') == original_url
    assert page.locator('#comparison-stats tbody tr').count() == 3
    assert page.evaluate("Array.from(document.querySelectorAll('#batch-distribution progress')).reduce((n,p)=>n+p.value,0)") == 107
    page.check('#comparison-match')
    page.click('#comparison-four')
    page.wait_for_selector('#comparison-stats:visible', timeout=20000)
    scores = page.locator('#comparison-stats tbody tr').evaluate_all("rows => rows.map(r => Number(r.cells[3].textContent))")
    assert all(abs(score - scores[0]) <= .0051 for score in scores), scores
    assert 'Menor tamanho' in page.inner_text('#comparison-status')
    with page.expect_download() as event:
        page.click('#download-zip-btn')
    with ZipFile(event.value.path()) as archive:
        names = archive.namelist()
        assert archive.testzip() is None
        assert len(set(names)) == 321, (len(names), names[:6])
        for suffix in ('.jpg', '.png', '.webp'):
            assert sum(name.endswith(suffix) for name in names) == 107, names[:6]
    with page.expect_navigation(wait_until='load'):
        page.evaluate("""() => {
            document.getElementById('compress-btn').click();
            if (document.getElementById('batch-cancel').disabled) throw Error('Expected active batch');
            document.getElementById('clear-session').click();
        }""")
    assert page.is_hidden('#workspace')
    assert page.locator('.batch-item').count() == 0
    assert not errors, errors
    browser.close()
    server.shutdown()
