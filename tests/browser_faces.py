"""Run with python tests/browser_faces.py using Playwright and Chromium."""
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

    photo = cv2.imread(str(Path(__file__).parent/'fixtures'/'astronaut.png'))
    white = np.full_like(photo,255)
    left, right, both = [np.hstack(pair) for pair in [(photo,white),(white,photo),(photo,photo)]]
    product = np.full_like(left, 255)
    product[150:350, 730:930] = [255,0,0]
    page.set_input_files('#file-input', [png(right,'right.png'),png(left,'left.png'),png(both,'both.png'),png(product,'product.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.click('#tab-dimension')
    page.fill('#max-width','1024')
    page.fill('#max-height','512')
    page.select_option('#output-format','image/png')
    page.click('#frame-panel > summary')
    page.wait_for_function("document.querySelector('#frame-source').width === 600")

    def export_batch():
        page.click('#frame-batch')
        page.click('#compress-btn')
        page.wait_for_selector('#download-zip-btn:enabled')
        with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
            return {name.split('-')[0].split('.')[0]:decode(archive.read(name))[:,:,:3] for name in archive.namelist()}

    page.select_option('#frame-focus','face')
    page.wait_for_function("document.querySelector('#frame-detections').textContent.includes('· 1.')")
    assert int(page.input_value('#frame-x')) > 420
    result = export_batch()
    for key in ['left','right']:
        assert result[key].shape[:2] == (512,512), (key, result[key].shape, page.inner_text("#batch-summary"),page.input_value("#frame-ratio"))
        score = cv2.matchTemplate(result[key], photo[32:172,160:290], cv2.TM_SQDIFF_NORMED)
        assert score.min() < 1e-5, (key,score.min())
    assert np.count_nonzero(result['product'][:,:,1] == 0) == 40000
    page.click('#frame-reset')
    page.check('#frame-privacy')
    assert page.is_disabled('#download-btn')
    page.click('#frame-batch')
    assert page.is_disabled('#download-zip-btn')
    result = export_batch()
    for key, offsets in [('left',[0]),('right',[512]),('both',[0,512])]:
        for x in offsets:
            area = result[key][80:140,190+x:260+x]
            assert len(np.unique(area.reshape(-1,3),axis=0)) < 50, key
            assert np.array_equal(result[key][300:,x:x+512], photo[300:])
    page.click('#frame-undo')
    assert not page.is_checked('#frame-privacy')
    page.select_option('#frame-focus','subject')
    assert page.input_value('#frame-ratio') == '1:1'
    result = export_batch()
    assert np.count_nonzero(result['product'][:,:,1] == 0) == 40000
    assert not errors,errors
    browser.close()
    server.shutdown()
