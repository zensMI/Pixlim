"""Run with python tests/browser_orientation.py using Playwright and Chromium."""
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
    photo = photo[:411,:499]
    def load():
        page.set_input_files('#file-input',[png(np.rot90(photo,i),f'photo{i}.png') for i in [1,0,2,3]])
        page.wait_for_selector('#download-zip-btn:enabled')
        page.select_option('#output-format','image/png')
        page.click('#tab-dimension')
        page.fill('#max-width','600')
        page.fill('#max-height','600')
        page.click('#frame-panel > summary')
        page.wait_for_function("document.querySelector('#frame-source').width === 411")
    load()
    page.click('#orientation-install')
    page.wait_for_selector('#orientation-run:enabled')
    page.context.set_offline(True)
    page.reload()
    load()
    page.select_option('#orientation-scope','all')
    page.click('#orientation-run')
    page.click('#orientation-run')
    page.wait_for_function("document.querySelector('#orientation-result').textContent.includes('cancelada')")
    assert page.is_disabled('#frame-undo')
    page.click('#orientation-run')
    page.wait_for_function("document.querySelector('#orientation-result').textContent.includes('Falhas')")
    summary = page.inner_text('#orientation-result')
    assert 'Giros automáticos · 3 · Incertas · 0 · Falhas · 0' in summary, summary
    page.wait_for_function("document.querySelector('#frame-source').width === 499")
    page.click('#frame-undo')
    assert page.locator('#frame-source').evaluate('el => el.width') == 411
    page.click('#frame-redo')
    assert page.locator('#frame-source').evaluate('el => el.width') == 499
    page.click('#frame-batch')
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert len(archive.namelist()) == 4
        for name in archive.namelist():
            result = decode(archive.read(name))
            assert np.array_equal(result[:,:,:3],photo), (name,result.shape)
    page.click('#orientation-delete')
    page.wait_for_selector('#orientation-install:enabled')
    assert page.is_disabled('#orientation-run')
    assert all(url.startswith(('http://127.0.0.1:', 'blob:', 'data:')) for url in requests)
    assert not errors,errors
    browser.close()
    server.shutdown()
