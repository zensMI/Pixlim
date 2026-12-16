"""Run with python tests/browser_cutout.py using Playwright and Chromium."""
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

    image = np.full((200, 300, 3), 255, np.uint8)
    image[50:150, 40:140] = [0, 0, 230]
    page.set_input_files('#file-input', [png(image, 'a.png'), png(image, 'b.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.select_option('#output-format', 'image/png')
    page.click('#cutout-panel summary')
    page.wait_for_selector('#cutout-suggest:visible')
    assert '#ffffff' in page.inner_text('#cutout-suggest')
    page.click('#cutout-suggest')
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert len(archive.namelist()) == 2
        for name in archive.namelist():
            im = decode(archive.read(name))
            assert im.shape == (200, 300, 4)
            assert im[0, 0, 3] == 0 and im[75, 50, 3] == 255
    canvas = page.locator('#cutout-canvas')
    page.select_option('#cutout-tool', 'erase')
    canvas.click(position={'x': 80, 'y': 80})
    mask = decode(download('#cutout-export'))
    assert mask[80, 80, 0] == 0 and mask[70, 60, 0] == 255
    page.select_option('#cutout-tool', 'restore')
    canvas.click(position={'x': 80, 'y': 80})
    mask = decode(download('#cutout-export'))
    assert mask[80, 80, 0] == 255
    page.check('#cutout-center')
    page.select_option('#cutout-background', 'solid')
    page.locator('#cutout-from').evaluate("e => {e.value='#00ff00'; e.dispatchEvent(new Event('input'))}")
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    flat = decode(download('#download-btn'))
    assert list(flat[0, 0, :3]) == [0, 255, 0]
    assert flat[100, 210, 2] > 220
    mask = decode(download('#cutout-export'))
    assert mask[0, 0, 0] == 0 and mask[100, 210, 0] > 240
    page.click('#cutout-reset')
    page.select_option('#cutout-removal', 'white')
    with ZipFile(BytesIO(download('#cutout-pack'))) as archive:
        assert len(archive.namelist()) == 2
        for name in archive.namelist():
            data = archive.read(name)
            assert data[8:12] == b'WEBP' and len(data) <= 102400
            assert decode(data).shape == (512, 512, 4)
    page.click('#cutout-reset')
    gray = np.zeros((20, 30, 3), np.uint8)
    gray[:, 15:] = 255
    page.set_input_files('#cutout-mask', png(gray))
    mask = decode(download('#cutout-export'))
    assert mask[80, 40, 0] == 0 and mask[80, 260, 0] == 255
    page.click('#cutout-reset')
    page.select_option('#cutout-tool', 'polygon')
    for x, y in [(10, 10), (100, 10), (100, 100), (10, 100)]:
        canvas.click(position={'x': x, 'y': y})
    page.click('#cutout-close')
    mask = decode(download('#cutout-export'))
    assert mask[40, 40, 0] == 255 and mask[40, 160, 0] == 0
    page.click('#cutout-reset')
    page.select_option('#cutout-tool', 'wand')
    canvas.click(position={'x': 10, 'y': 10})
    mask = decode(download('#cutout-export'))
    assert mask[0, 0, 0] == 0 and mask[80, 80, 0] == 255
    page.click('#cutout-clear')
    page.select_option('#cutout-removal', 'border')
    mask = decode(download('#cutout-export'))
    assert mask[0, 0, 0] == 0 and mask[80, 80, 0] == 255
    page.fill('#cutout-outline', '4')
    page.fill('#cutout-feather', '2')
    page.select_option('#cutout-background', 'gradient')
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    gradient = decode(download('#download-btn'))
    assert gradient[0, 0, 2] > gradient[-1, 0, 2] + 100
    page.click('#cutout-reset')
    page.select_option('#cutout-background', 'blend')
    blue = np.full_like(image, [255, 0, 0])
    page.set_input_files('#cutout-photo', png(blue))
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    blend = decode(download('#download-btn'))
    assert list(blend[10, 10, :3]) == [255, 0, 0] and list(blend[80, 80, :3]) == [0, 0, 0]
    page.select_option('#cutout-background', 'stories')
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    story = decode(download('#download-btn'))
    assert story.shape[0] * 9 == story.shape[1] * 16
    assert story[story.shape[0] // 2, story.shape[1] // 3, 2] > 200
    assert not errors, errors
    browser.close()
    server.shutdown()
