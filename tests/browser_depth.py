"""Run with python tests/browser_depth.py using Playwright and Chromium."""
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

    page.set_default_timeout(45000)

    def png(image, name='imagem.png'):
        return {'name': name, 'mimeType': 'image/png', 'buffer': cv2.imencode('.png', image)[1].tobytes()}

    def decode(data):
        return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)

    def download(selector):
        with page.expect_download() as event:
            page.click(selector)
        return event.value.path().read_bytes()

    photo = cv2.imread(str(Path(__file__).parent/'fixtures'/'astronaut.png'))
    def load():
        page.set_input_files('#file-input', [png(photo,'a.png'),png(photo,'b.png')])
        page.wait_for_selector('#download-zip-btn:enabled')
        page.select_option('#output-format','image/png')
        page.click('#tab-dimension')
        page.fill('#max-width','512')
        page.fill('#max-height','512')
        page.click('#cutout-panel > summary')
    load()
    page.click('#depth-install')
    page.wait_for_selector('#depth-export:enabled')
    page.context.set_offline(True)
    page.reload()
    load()
    page.wait_for_selector('#depth-export:enabled')
    page.click('#depth-export')
    page.click('#depth-export')
    page.wait_for_function("document.querySelector('#depth-status').textContent.includes('cancelada')")
    maps = []
    for bits in [16,8]:
        page.select_option('#depth-bits',str(bits))
        raw = download('#depth-export')
        assert raw[24:26] == bytes([bits,0])
        z = decode(raw)
        assert z.dtype == np.dtype('uint'+str(bits)) and z.shape == photo.shape[:2]
        assert np.unique(z).size > (1000 if bits == 16 else 180)
        maps.append(z.astype(float)/((1<<bits)-1))
    z = maps[0]
    assert np.abs(z-maps[1]).max() < .0021
    assert z[95:140,185:240].mean() > z[:70,:80].mean()
    page.select_option('#cutout-portrait','depth')
    page.fill('#cutout-focus','55')
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert len(archive.namelist()) == 2
        for name in archive.namelist():
            result = decode(archive.read(name))[:,:,:3]
            diff = np.abs(result.astype(float)-photo)
            assert diff[z>.6].mean() < .5
            assert diff[z<.3].mean() > 1
    page.click('#depth-delete')
    page.wait_for_selector('#depth-install:enabled')
    assert page.is_disabled('#depth-export')
    assert page.input_value('#cutout-portrait') == ''
    assert all(url.startswith(('http://127.0.0.1:', 'blob:', 'data:')) for url in requests)
    assert not errors, errors
    browser.close()
    server.shutdown()
