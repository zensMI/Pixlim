"""Run with python tests/browser_layout.py using Playwright and Chromium."""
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

    image = np.full((60, 120, 3), [40,90,180], np.uint8)
    image[:, :60] = [210,130,50]
    page.set_input_files('#file-input', [png(image,'a.png'), png(image[:,::-1],'b.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.select_option('#output-format', 'image/png')
    page.click('#tab-dimension')

    def run():
        page.click('#compress-btn')
        page.wait_for_selector('#download-zip-btn:enabled')
        return download('#download-btn')

    page.select_option('#size-kind', 'box')
    page.fill('#size-width','96')
    page.fill('#size-height','96')
    page.select_option('#size-mode','pad')
    page.click('#size-advanced summary')
    page.select_option('#size-background','solid')
    page.select_option('#size-interpolation','nearest')
    data = run()
    result = decode(data)
    assert result.shape[:2] == (96,96),result.shape
    assert result[0,0,:3].tolist() == [255,255,255]
    assert result[30,0,:3].tolist() == [210,130,50]
    assert data.count(b'pHYs') == 1 and int.from_bytes(data.split(b'pHYs')[1][:4],'big') == 11811
    page.select_option('#size-unit','in')
    page.fill('#size-width','1')
    page.fill('#size-height','0.5')
    page.select_option('#size-dpi','150')
    assert decode(run()).shape[:2] == (75,150)
    page.select_option('#size-kind','percent')
    page.fill('#size-value','200')
    result = decode(run())
    assert result.shape[:2] == (120,240)
    assert np.array_equal(result[:,:,:3], image.repeat(2,axis=0).repeat(2,axis=1))
    page.fill('#size-onlyIfLargerThan','150')
    assert decode(run()).shape[:2] == (60,120)
    page.click('#assets-panel summary')

    def parts():
        with ZipFile(BytesIO(download('#assets-export'))) as archive:
            return {name:decode(archive.read(name)) for name in archive.namelist()}

    page.select_option('#assets-kind','mobile')
    page.fill('#assets-base','32')
    assert [v.shape[:2] for v in parts().values()] == [(16,32),(32,64),(48,96)]
    page.select_option('#assets-kind','responsive')
    page.fill('#assets-widths','24,36,60')
    assert [v.shape[1] for v in parts().values()] == [24,36,60]
    page.select_option('#assets-kind','grid')
    assert [v.shape[:2] for v in parts().values()] == [(20,40)] * 9
    page.select_option('#assets-kind','slices')
    page.fill('#assets-slice','23')
    assert [v.shape[0] for v in parts().values()] == [23,23,14]
    page.select_option('#assets-kind','horizontal')
    page.fill('#assets-gap','4')
    result = decode(download('#assets-export'))
    assert result.shape == (60,244,4), result.shape
    assert result[0,121,3] == 0
    assert result[0,0,:3].tolist() == result[0,-1,:3].tolist()
    page.select_option('#size-kind','original')
    page.fill('#size-padding','10')
    page.select_option('#size-background','texture')
    page.set_input_files('#size-texture', png(np.full((8,8,3), [16,32,64], np.uint8)))
    decorated = decode(run())
    assert decorated.shape[:2] == (80,140)
    assert decorated[1,1,:3].tolist() == [16,32,64]
    page.select_option('#size-background','linear')
    page.select_option('#size-frame','photo')
    page.fill('#size-caption','Pixlim')
    page.check('#size-shadow')
    decorated = decode(run())
    assert decorated.shape[:2] == (204,224), decorated.shape
    assert not np.array_equal(decorated[0,0],decorated[-1,-1])
    assert np.min(decorated[130:180,70:150,:3]) < 100
    page.select_option('#output-format','image/jpeg')
    jpg = run()
    assert jpg[6:11] == b'JFIF\x00' and jpg[13:18] == bytes([1,0,150,0,150]), jpg[:20]
    page.click('#developer-tools > summary')
    page.get_by_text('Configuração do projeto', exact=True).click()
    config = download('#export-project-config')
    page.select_option('#size-kind','')
    page.set_input_files('#import-project-config', {'name':'settings.json','mimeType':'application/json','buffer':config})
    page.wait_for_function("document.querySelector('#size-kind').value === 'original'")
    assert page.is_checked('#size-shadow')
    assert page.input_value('#size-caption') == 'Pixlim'
    assert decode(run()).shape[:2] == (204,224)
    assert not errors, errors
    browser.close()
    server.shutdown()
