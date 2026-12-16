"""Run with python tests/browser_foreground.py using Playwright and Chromium."""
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
    requests = []
    page.on("request", lambda r: requests.append(r.url))
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.wait_for_function("!!navigator.serviceWorker.controller")

    page.set_default_timeout(8000)

    def png(image, name='imagem.png'):
        return {'name': name, 'mimeType': 'image/png', 'buffer': cv2.imencode('.png', image)[1].tobytes()}

    def decode(data):
        return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)

    def download(selector):
        with page.expect_download() as event:
            page.click(selector)
        return event.value.path().read_bytes()

    photo = cv2.imread(str(Path(__file__).parent/'fixtures'/'astronaut.png'))
    photo = cv2.cvtColor(photo,cv2.COLOR_BGR2BGRA)
    photo[90:110,200:220,3] = 100

    def load():
        page.set_input_files('#file-input', [png(photo,'a.png'),png(photo,'b.png')])
        page.wait_for_selector('#download-zip-btn:enabled')
        page.select_option('#output-format','image/png')
        page.click('#tab-dimension')
        page.fill('#max-width','512')
        page.fill('#max-height','512')
        page.click('#cutout-panel > summary')

    load()
    page.wait_for_selector('#cutout-install:enabled')
    assert not any('/public/models/' in url for url in requests)
    page.click('#cutout-install')
    page.wait_for_selector('#cutout-delete:enabled',timeout=20000)
    assert 'offline' in page.inner_text('#cutout-model')
    page.context.set_offline(True)
    page.reload()
    load()
    page.wait_for_selector('#cutout-delete:enabled')
    page.select_option('#cutout-removal','u2netp')
    page.click('#compress-btn')
    page.wait_for_function("() => !document.querySelector('#compress-btn').disabled",timeout=60000)
    assert page.is_enabled('#download-zip-btn'), (page.inner_text('#batch-summary'),page.inner_text('#cutout-status'))
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert len(archive.namelist()) == 2
        for name in archive.namelist():
            image = decode(archive.read(name))
            assert image.shape == (512,512,4)
            alpha = image[:,:,3]
            assert alpha[:65,:80].mean() < 40
            assert alpha[115:140,200:250].mean() > 215
            assert alpha[90:110,200:220].max() <= 100
    page.click('#cutout-delete')
    page.wait_for_selector('#cutout-install:enabled')
    assert page.input_value('#cutout-removal') == ''
    assert page.evaluate("async () => (await (await caches.open('pixlim-onnx-v1')).keys()).length") == 0
    assert all(url.startswith(('http://127.0.0.1:', 'blob:', 'data:')) for url in requests)
    assert not errors, errors
    browser.close()
    server.shutdown()
