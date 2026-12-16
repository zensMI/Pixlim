"""Run with python tests/browser_adaptive.py using Playwright and Chromium."""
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

    import json, base64, re
    image = np.random.default_rng(9).integers(0,256,(128,192),dtype=np.uint8)
    image = np.repeat(image[:,:,None],3,axis=2)
    page.set_input_files('#file-input',[png(image,'a.png'),png(image,'b.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.select_option('#output-format','image/jpeg')
    page.click('#adaptive-panel summary')
    page.click('#tab-quality')

    def run():
        page.click('#compress-btn')
        page.wait_for_selector('#download-zip-btn:enabled')
        return download('#download-btn')

    page.select_option('#adaptive-metric','psnr')
    page.fill('#adaptive-minimum','35')
    data = run()
    measured = cv2.PSNR(image,decode(data))
    info = page.inner_text('#adaptive-result')
    assert measured >= 35 and 'PSNR' in info, (measured,info)
    assert abs(float(re.search(r'PSNR ([0-9.]+)', info)[1])-measured) < .5
    page.select_option('#adaptive-metric','ssim')
    run()
    info = page.inner_text('#adaptive-result')
    assert float(re.search(r'SSIM ([0-9.]+)', info)[1]) >= .96, info
    page.select_option('#adaptive-metric','psnr')
    assert run() == data
    assert 'reutilizado' in page.inner_text('#adaptive-result')
    page.click('#adaptive-report summary')
    page.click('#adaptive-hashes')
    page.wait_for_selector('#adaptive-code:visible')
    codes = json.loads(page.input_value('#adaptive-code'))
    assert len(codes['blurHash']) == 28 and len(base64.b64decode(codes['thumbHash'])) > 5
    assert decode(base64.b64decode(codes['lqip'].split(',')[1])).shape[1] == 20
    page.fill('#adaptive-views','50000')
    assert 'por mês' in page.inner_text('#adaptive-savings')
    page.select_option('#adaptive-metric','')
    page.check('#adaptive-roi')
    page.select_option('#output-format','image/png')
    page.check('#adaptive-compact')
    out = decode(run())
    assert np.array_equal(out[50:75,75:110,:3],image[50:75,75:110])
    assert out[:20,:20,:3].std() < image[:20,:20].std()/2
    page.uncheck('#adaptive-roi')
    page.click('#tab-target')
    page.fill('#target-size','10')
    page.fill('#target-tolerance','5')
    page.select_option('#output-format','image/jpeg')
    assert len(run()) <= 10240
    page.click('#developer-tools > summary')
    page.select_option('#dev-tool','svg')
    page.select_option('#dev-svg-format','optimized')
    svg = b'<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="blue"/></defs><path id="unused" fill="url(#blue)" d="M 1.1498 3.402 L 4.7 8.001 Z"/></svg>'
    page.set_input_files('#dev-files', {'name':'a.svg','mimeType':'image/svg+xml','buffer':svg})
    page.click('#dev-run')
    optimized = download('#dev-download')
    assert b'blue' in optimized and b'unused' not in optimized and b'M1.15 3.4L4.7 8Z' in optimized, optimized
    from PIL import Image, ImageCms
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
    fp = BytesIO()
    Image.fromarray(image).save(fp,format='PNG',icc_profile=profile)
    tagged = {'name':'tag.png','mimeType':'image/png','buffer':fp.getvalue()}
    page.set_input_files('#file-input',[tagged,png(image,'other.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.click('#tab-quality')
    page.check('#adaptive-icc')
    jpg = run()
    assert Image.open(BytesIO(jpg)).info['icc_profile'] == profile
    page.select_option('#output-format','image/png')
    assert Image.open(BytesIO(run())).info['icc_profile'] == profile
    page.uncheck('#adaptive-icc')
    page.check('#adaptive-reuse')
    page.check('#adaptive-cap')
    fp = BytesIO()
    Image.fromarray(image).save(fp,format='JPEG',quality=30)
    old = {'name':'small.jpg','mimeType':'image/jpeg','buffer':fp.getvalue()}
    page.select_option('#output-format','image/jpeg')
    page.set_input_files('#file-input',[old,png(image,'another.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    assert run() == fp.getvalue()
    assert 'originais' in page.inner_text('#adaptive-result')
    page.uncheck('#adaptive-reuse')
    assert len(run()) <= len(fp.getvalue())
    page.uncheck('#adaptive-cap')
    page.context.set_offline(False)
    page.check('#adaptive-wasm')
    page.select_option('#output-format','image/webp')
    page.fill('#codec-effort','0')
    fast = run()
    assert fast[:4] == b'RIFF' and b'VP8 ' in fast[:32]
    page.context.set_offline(True)
    page.fill('#codec-effort','9')
    slow = run()
    assert slow != fast and slow[:4] == b'RIFF'
    page.uncheck('#adaptive-wasm')
    page.select_option('#output-format','smart')
    alpha = np.full((512,512,4),255,np.uint8)
    alpha[13,27,3] = 0
    page.set_input_files('#file-input',[png(alpha,'alpha.png'),png(image,'pic.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    result = decode(run())
    assert result[13,27,3] == 0
    assert not errors, errors
    browser.close()
    server.shutdown()
