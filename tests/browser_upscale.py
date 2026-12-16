"""Run with python tests/browser_upscale.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from os import environ
from io import BytesIO
from zipfile import ZipFile
import cv2
import onnxruntime as ort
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

    root = Path(__file__).resolve().parents[1]
    photo = cv2.imread(str(root/'tests/fixtures/astronaut.png'))
    photo = cv2.resize(photo,(173,173),interpolation=cv2.INTER_AREA)[:60]
    input_rgb = photo[:,:,::-1].transpose(2,0,1)[None].astype(np.float32)/255
    session = ort.InferenceSession(str(root/'public/models/realesr-general-x4v3.onnx'))
    reference = session.run(None,{'input':input_rgb})[0][0].transpose(1,2,0)[:,:,::-1]
    reference = reference * 255
    def load():
        page.set_input_files('#file-input',[png(photo,'a.png'),png(photo,'b.png')])
        page.wait_for_selector('#download-zip-btn:enabled')
        page.select_option('#output-format','image/png')
        page.click('#tab-dimension')
        page.fill('#max-width','1024')
        page.fill('#max-height','1024')
        page.click('#restore-settings > summary')

    load()
    page.click('#restore-install')
    page.wait_for_selector('#restore-delete:enabled',timeout=20000)
    page.click('#cutout-panel > summary')
    page.click('#cutout-install')
    page.wait_for_selector('#cutout-delete:enabled',timeout=20000)
    page.click('#cutout-delete')
    page.wait_for_selector('#cutout-install:enabled')
    assert page.is_enabled('#restore-delete')
    assert len([url for url in requests if url.endswith('ort-wasm-simd-threaded.wasm')]) == 1
    page.context.set_offline(True)
    page.reload()
    load()
    page.wait_for_selector('#restore-delete:enabled')
    for factor in (2,4):
        page.select_option('#restore-factor','ai'+str(factor))
        page.click('#compress-btn')
        page.wait_for_selector('#download-zip-btn:enabled',timeout=60000)
        result = decode(download('#download-btn'))[:,:,:3]
        expected = reference if factor == 4 else cv2.resize(reference,None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA)
        assert result.shape == expected.shape, result.shape
        diff = np.abs(result.astype(float) - np.clip(expected.round(),0,255))
        assert diff.max() <= 2 and diff.mean() < .05, (diff.max(),diff.mean())
    page.click('#restore-delete')
    page.wait_for_selector('#restore-install:enabled')
    assert page.input_value('#restore-factor') == '1'
    assert page.evaluate("async () => (await (await caches.open('pixlim-onnx-v1')).keys()).length") == 0
    assert all(url.startswith(('http://127.0.0.1:', 'blob:', 'data:')) for url in requests)
    assert not errors, errors
    browser.close()
    server.shutdown()
