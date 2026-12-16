"""Run with python tests/browser_semantic.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from os import environ
from io import BytesIO
from zipfile import ZipFile
from PIL import Image, IptcImagePlugin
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
    requests = []
    page.on("request", lambda r: requests.append(r.url))
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.wait_for_function("!!navigator.serviceWorker.controller")

    page.set_default_timeout(45000)

    def png(image, name='imagem.png'):
        return {'name': name, 'mimeType': 'image/png', 'buffer': cv2.imencode('.png', image)[1].tobytes()}

    def decode(data):
        return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)

    def download(selector):
        with page.expect_download() as event:
            page.click(selector)
        return event.value.path().read_bytes()

    fixtures = Path(__file__).parent/'fixtures'
    page.click('#semantic-panel > summary')
    page.click('#semantic-install')
    page.wait_for_selector('#semantic-run:enabled')
    page.context.set_offline(True)
    page.select_option('#semantic-mode','iptc')
    page.set_input_files('#file-input',[png(cv2.imread(str(fixtures/f)),n+'.png')
        for f,n in [('astronaut.png','one'),('chelsea.png','two')]])
    page.wait_for_function("() => !document.querySelector('#compress-btn').disabled && document.querySelectorAll('.batch-item').length === 2")
    page.select_option('#output-format','image/jpeg')
    page.click('#compress-btn')
    page.wait_for_function("() => !document.querySelector('#compress-btn').disabled")
    assert 'astronauta' in page.inner_text('#batch-grid')
    assert page.is_enabled('#download-zip-btn')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert len(archive.namelist()) == 2
        for name in archive.namelist():
            jpeg = Image.open(BytesIO(archive.read(name)))
            tags = IptcImagePlugin.getiptcinfo(jpeg)
            if name.startswith('one'):
                assert tags and b'astronauta' in tags[2,25]
            if name.startswith('two'):
                assert tags and b'gato' in tags[2,25]
    page.click('.image-analysis > summary')
    page.wait_for_selector('#visual-audit:visible')
    assert 'astronauta' in page.input_value('#visual-alt')
    assert 'astronauta' in page.inner_text('#visual-name')
    page.click('.image-analysis > summary')
    def search():
        page.fill('#semantic-query','achar foto com gato')
        page.click('#semantic-run')
        page.wait_for_function("document.querySelector('#semantic-status').textContent.includes('Correspondências')")
        assert 'two' in page.inner_text('#history-list') and 'one' not in page.inner_text('#history-list')
    search()
    assert page.locator('.batch-item').count() == 1
    assert 'two' in page.inner_text('#batch-grid')
    page.click('#semantic-clear')
    assert page.locator('.batch-item').count() == 2
    page.check('#journalism-mode')
    page.wait_for_selector('#download-zip-btn:enabled')
    assert page.is_hidden('#semantic-panel')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        for name in archive.namelist():
            assert not IptcImagePlugin.getiptcinfo(Image.open(BytesIO(archive.read(name))))
    page.reload()
    page.click('#semantic-panel > summary')
    search()
    page.click('#semantic-delete')
    page.wait_for_selector('#semantic-install:enabled')
    assert page.evaluate("async () => (await (await caches.open('pixlim-onnx-v1')).keys()).length") == 0
    assert all(url.startswith(('http://127.0.0.1:', 'blob:', 'data:')) for url in requests)
    assert not errors,errors
    browser.close()
    server.shutdown()
