"""Run with python tests/browser_segment.py using Playwright and Chromium."""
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
    photo = photo[:400]
    def load():
        page.set_input_files('#file-input', [png(photo,'a.png'),png(photo,'b.png')])
        page.wait_for_selector('#download-zip-btn:enabled')
        page.select_option('#output-format','image/png')
        page.click('#tab-dimension')
        page.fill('#max-width','512')
        page.fill('#max-height','512')
        page.click('#cutout-panel > summary')
    load()
    page.click('#sam-install')
    page.wait_for_selector('#sam-delete:enabled')
    page.context.set_offline(True)
    page.reload()
    load()
    page.wait_for_selector('#sam-delete:enabled')
    canvas = page.locator('#cutout-canvas')
    def actions(n):
        page.wait_for_function("""n => {
            const text = document.querySelector('#cutout-status').textContent;
            if (!text.includes('ações manuais') && !text.includes('…')) throw Error(text);
            return text.includes(n+' ações manuais');
        }""",arg=n)
    def click(x,y):
        box = canvas.bounding_box()
        canvas.click(position={'x':box['width']*x/512,'y':box['height']*y/400})
    page.select_option('#cutout-tool','sam-exclude')
    actions(0)
    click(225,330)
    assert 'primeiro' in page.inner_text('#cutout-status')
    page.select_option('#cutout-tool','sam-keep')
    actions(0)
    click(224,110)
    page.click('#sam-cancel')
    assert 'cancelada' in page.inner_text('#cutout-status')
    click(224,110)
    actions(1)
    first = decode(download('#cutout-export'))
    assert first.shape[:2] == (400,512)
    assert first[110,224,0] > 240 and first[0,0,0] == 0 and first[330,225,0] == 0
    click(225,330)
    actions(2)
    expanded = decode(download('#cutout-export'))
    assert expanded[330,225,0] > 240 and expanded[110,224,0] > 240
    page.click('#cutout-undo')
    actions(1)
    page.select_option('#cutout-tool','sam-exclude')
    actions(1)
    click(225,330)
    actions(2)
    second = decode(download('#cutout-export'))
    assert second[330,225,0] == 0 and second[110,224,0] > 240
    assert not np.array_equal(first,second)
    page.click('#cutout-undo')
    actions(1)
    assert np.array_equal(decode(download('#cutout-export')),first)
    page.click('#sam-delete')
    page.wait_for_selector('#sam-install:enabled')
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert len(archive.namelist()) == 2
        for name in archive.namelist():
            result = decode(archive.read(name))
            if name.startswith('a'):
                assert np.array_equal(result[:,:,3],first[:,:,0])
            else:
                assert np.array_equal(result[:,:,:3],photo)
                assert result.shape[2] == 3 or result[:,:,3].min() == 255
    assert all(url.startswith(('http://127.0.0.1:', 'blob:', 'data:')) for url in requests)
    assert not errors,errors
    browser.close()
    server.shutdown()
