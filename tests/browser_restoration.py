"""Run with python tests/browser_restoration.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile
import cv2
import numpy as np
from shutil import which
from threading import Thread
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

    image = np.full((96, 128, 3), 70, np.uint8)
    image[46:51, 62:67] = [20, 20, 235]
    page.set_input_files('#file-input', [png(image, 'a.png'), png(image, 'b.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.select_option('#output-format', 'image/png')
    page.click('#restore-settings summary')
    page.click('#restore-panel summary')
    page.wait_for_function("document.querySelector('#restore-status').textContent.includes('retoques')")
    page.select_option('#restore-zoom', '2')
    page.select_option('#restore-tool', 'eye')
    page.fill('#restore-brush', '8')
    page.click('#restore-after')

    def run():
        page.click('#compress-btn')
        page.wait_for_selector('#download-zip-btn:enabled')

    run()
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        reds = [decode(archive.read(name))[48, 64, 2] for name in archive.namelist() if name.endswith('.png')]
        assert min(reds) < 50 and max(reds) == 235, reds
    page.click('#restore-undo')
    page.select_option('#restore-factor', '2')
    run()
    result = decode(download('#download-btn'))
    assert result.shape[:2] == (192, 256), result.shape
    assert result[96, 128, 2] == 235
    page.select_option('#restore-profile', 'code')
    page.select_option('#restore-method', 'edges')
    run()
    result = decode(download('#download-btn'))
    assert set(np.unique(result[:, :, :3])) == {0, 255}
    assert not errors, errors
    browser.close()
    server.shutdown()
