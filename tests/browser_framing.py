"""Run with python tests/browser_framing.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from os import environ
from io import BytesIO
from zipfile import ZipFile
import cv2
import numpy as np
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
    page.set_default_timeout(8000)

    def png(image, name='imagem.png'):
        return {'name': name, 'mimeType': 'image/png', 'buffer': cv2.imencode('.png', image)[1].tobytes()}

    def decode(data):
        return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)

    def download(selector):
        with page.expect_download() as event:
            page.click(selector)
        return event.value.path().read_bytes()

    image = np.full((100, 200, 3), 20, np.uint8)
    image[20:80, 40:160] = [120, 180, 220]
    page.set_input_files('#file-input', [png(image, 'a.png'), png(cv2.resize(image, (400,200)), 'b.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.select_option('#output-format', 'image/png')
    page.click('#frame-panel summary')
    page.wait_for_function("document.querySelector('#frame-source').width === 200")

    def run():
        page.click('#compress-btn')
        page.wait_for_selector('#download-zip-btn:enabled')

    canvas = page.locator('#frame-source')
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    page.mouse.move(box['x'] + .2 * box['width'], box['y'] + .2 * box['height'])
    page.mouse.down()
    page.mouse.move(box['x'] + .8 * box['width'], box['y'] + .8 * box['height'], steps=4)
    page.mouse.up()
    page.wait_for_function("document.querySelector('#frame-width').value == 120")
    page.click('#frame-right')
    page.click('#frame-undo')
    page.click('#frame-redo')
    page.fill('#frame-name', 'Retrato')
    page.click('#frame-save')
    page.click('#frame-reset')
    page.click('#frame-load')
    page.click('#frame-batch')
    run()
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        results = [decode(archive.read(n)) for n in archive.namelist() if n.endswith('.png')]
        assert sorted(r.shape[:2] for r in results) == [(120,60),(240,120)], [r.shape for r in results]
    page.click('#frame-reset')
    page.select_option('#frame-shape','star')
    page.check('#frame-invert')
    run()
    out = decode(download('#download-btn'))
    assert out[50,100,3] == 0 and out[1,1,3] == 255
    page.click('#frame-reset')
    page.click('#frame-detect')
    run()
    out = decode(download('#download-btn'))
    assert out.shape[:2] == (60,120), out.shape
    assert out[30,60,:3].tolist() == [120,180,220]
    with ZipFile(BytesIO(download('#frame-cube'))) as archive:
        assert sorted(archive.namelist()) == ['nx.png','ny.png','nz.png','px.png','py.png','pz.png']
        for name in archive.namelist():
            assert decode(archive.read(name)).shape[:2] == (50,50)
    page.click('#frame-reset')
    page.click('#tab-dimension')
    page.fill('#max-width','80')
    page.fill('#max-height','80')
    # A delayed canvas paint must not overwrite the next coordinate being typed.
    assert page.evaluate("""async () => {
        const guide = document.querySelector('#frame-guide');
        guide.dispatchEvent(new Event('change'));
        const x = document.querySelector('#frame-x');
        x.focus();
        x.value = '39';
        x.dispatchEvent(new Event('input'));
        await new Promise(requestAnimationFrame);
        return x.value;
    }""") == '39'
    for field, value in [('x','40'),('y','20'),('width','75'),('height','55')]:
        page.fill('#frame-' + field, value)
        page.press('#frame-' + field, 'Tab')
        page.wait_for_function("document.querySelector('#frame-" + field + "').value == " + value)
    run()
    out = decode(download('#download-btn'))
    assert out.shape[:2] == (55,75), out.shape
    assert np.array_equal(out[:,:,:3],image[20:75,40:115,:])
    assert not errors, errors
    browser.close()
    server.shutdown()
