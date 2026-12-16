"""Run with python tests/browser_color.py using Playwright and Chromium."""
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

    image = np.full((96, 128, 3), [60, 90, 120], np.uint8)
    page.set_input_files('#file-input', [png(image, 'a.png'), png(image, 'b.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.select_option('#output-format', 'image/png')
    page.click('#color-panel summary')
    page.wait_for_function("document.querySelector('#color-preview').width === 128")

    def apply():
        page.click('#color-add')
        page.click('#compress-btn')
        page.wait_for_selector('#download-zip-btn:enabled')
        result = decode(download('#download-btn'))
        page.locator('#effects-panel').evaluate('el => el.open = true')
        page.click('#effects-clear')
        page.wait_for_function("document.querySelector('#color-preview').width === 128")
        return result[20, 20, :3].tolist()

    page.select_option('#color-type', 'neutral')
    page.click('#color-preview')
    assert apply() == [90, 90, 90]
    page.select_option('#color-type', 'levels')
    page.locator('#color-fields [name=outBlack]').fill('255')
    page.wait_for_function("document.querySelector('#color-histogram').getContext('2d').getImageData(255,30,1,1).data[3] > 0")
    assert apply() == [255, 255, 255]
    page.select_option('#color-type', 'curves')
    page.select_option('#color-fields select', 'r')
    page.locator('#color-curve').click(position={'x': 120, 'y': 55})
    pixel = apply()
    assert pixel[:2] == [60, 90] and abs(pixel[2] - 200) <= 2, pixel
    page.select_option('#color-type', 'lut')
    def lut(text):
        page.set_input_files('#color-file', {'name': 'swap.cube', 'mimeType': 'text/plain', 'buffer': text.encode()})
    lut('LUT_3D_SIZE 2')
    page.wait_for_function("document.querySelector('#color-status').textContent.includes('inválida')")
    assert page.is_disabled('#color-add')
    lut('LUT_3D_SIZE 2\n' + '\n'.join(f'{b} {g} {r}' for b in range(2) for g in range(2) for r in range(2)))
    assert apply() == [120, 90, 60]
    page.select_option('#color-type', 'threshold')
    page.locator('#color-fields input').fill('50')
    assert apply() == [255, 255, 255]
    page.select_option('#color-type', 'exposure')
    page.locator('#color-fields input').fill('1')
    assert apply() == [120, 180, 240]
    assert not errors, errors
    browser.close()
    server.shutdown()
