"""Run with python tests/browser_formats.py using Playwright and Chromium."""
import os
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

handler = partial(SimpleHTTPRequestHandler, directory=str(Path(__file__).resolve().parents[1] / os.getenv("PIXLIM_TEST_ROOT",".")))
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

    from PIL import Image
    page.set_default_timeout(12000)
    image = np.random.default_rng(17).integers(0,256,(71,123,3),dtype=np.uint8)
    page.set_input_files('#file-input',[png(image,'a.png'),png(image,'b.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.click('#tab-quality')

    def run():
        page.click('#compress-btn')
        page.wait_for_selector('#download-zip-btn:enabled')
        return download('#download-btn')

    page.select_option('#output-format','dds')
    for mode in ['DXT1','DXT5']:
        page.select_option('#codec-dds',mode)
        data = run()
        assert data[84:88].decode() == mode
        dds = Image.open(BytesIO(data))
        dds.load()
        assert dds.size == (123,71)
    page.select_option('#output-format','tiff')
    for mode,tag in [('lzw',5),('none',1),('deflate',8)]:
        page.select_option('#codec-tiff',mode)
        tiff = Image.open(BytesIO(run()))
        assert tiff.tag_v2[259] == tag
        assert np.array_equal(np.asarray(tiff)[:,:,:3],image[:,:,::-1])
    page.select_option('#output-format','png8')
    page.fill('#codec-colors','8')
    page.fill('#codec-strength','50')
    indexed = Image.open(BytesIO(run()))
    assert indexed.mode == 'P' and len(indexed.getcolors()) <= 8
    page.select_option('#output-format','gif')
    page.fill('#codec-colors','4')
    no_dither = None
    for strength in [0,100]:
        page.fill('#codec-strength',str(strength))
        frame = Image.open(BytesIO(run()))
        frame.load()
        assert len(frame.getcolors()) <= 4
        if strength: assert no_dither != frame.tobytes()
        else: no_dither = frame.tobytes()
    page.select_option('#output-format','cur')
    page.fill('#codec-x','13')
    page.fill('#codec-y','8')
    assert run()[10:14] == bytes([13,0,8,0])
    for fmt,offset in [('bmp',28),('tga',16)]:
        page.select_option('#output-format',fmt)
        for bpp in (24,32):
            page.select_option('#codec-bits',str(bpp))
            assert run()[offset] == bpp
    page.select_option('#output-format','pdf')
    page.fill('#codec-margin','30')
    pdf = run()
    assert b'/MediaBox [0 0 183 131]' in pdf
    batch = download('#codec-pdf-batch')
    assert batch.count(b'/MediaBox [0 0 183 131]') == 2
    page.select_option('#output-format','mozjpeg')
    for mode,sampling in [('422',(2,1)),('444',(1,1)),('420',(2,2))]:
        if mode == '444':
            page.context.set_offline(False)
        if mode == '420':
            page.context.set_offline(True)
            page.uncheck('#codec-progressive')
        page.select_option('#codec-chroma',mode)
        jpg = Image.open(BytesIO(run()))
        jpg.load()
        assert jpg.layer[0][1:3] == sampling, jpg.layer
        assert bool(jpg.info.get('progressive')) == (mode != '420')
    page.select_option('#output-format','image/png')
    page.click('#svg-import summary')
    page.select_option('#svg-dpi','150')
    page.fill('#svg-scale','200')
    svg = {'name':'blue.svg','mimeType':'image/svg+xml','buffer':b'<svg xmlns="http://www.w3.org/2000/svg" width="1in" height="0.5in"><rect width="100%" height="100%" fill="blue"/></svg>'}
    psd = {'name':'layers.psd','mimeType':'image/vnd.adobe.photoshop','buffer':(Path(__file__).parent/'fixtures/layers.psd').read_bytes()}
    page.set_input_files('#file-input',[svg,psd])
    page.wait_for_selector('#download-zip-btn:enabled')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert len(archive.namelist()) == 2, (archive.namelist(),page.inner_text('#batch-summary'))
        for name in archive.namelist():
            result = decode(archive.read(name))
            if 'blue' in name:
                assert result.shape[:2] == (150,300),result.shape
                assert result[4,4,:3].tolist() == [255,0,0]
            else:
                assert result.shape[:2] == (16,32)
                assert result[4,4,:3].tolist() == [0,0,255],result[4,4]
                assert result[4,24,:3].tolist() == [255,0,0]
    fp = BytesIO()
    Image.fromarray(image[:,:,::-1]).save(fp, format='TIFF', compression='tiff_lzw')
    page.set_input_files('#file-input',[
        {'name':'again.dds','mimeType':'image/vnd-ms.dds','buffer':data},
        {'name':'again.tif','mimeType':'image/tiff','buffer':fp.getvalue()}])
    page.wait_for_selector('#download-zip-btn:enabled')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        results = [decode(archive.read(n)) for n in archive.namelist()]
        assert len(results) == 2
        assert any(np.array_equal(r[:,:,:3],image) for r in results)
        assert any(np.max(np.abs(r[:,:,:3].astype(int) - np.asarray(dds)[:,:,2::-1].astype(int))) <= 3 for r in results)
    page.context.set_offline(False)
    fixtures = Path(__file__).parent/'fixtures'
    originals = [{'name':'split.'+ext,'mimeType':'image/'+ext,'buffer':(fixtures/('split.'+ext)).read_bytes()} for ext in ['heic','jxl']]
    page.set_input_files('#file-input', originals)
    page.wait_for_selector('#download-zip-btn:enabled')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert len(archive.namelist()) == 2, page.inner_text('#batch-summary')
        for name in archive.namelist():
            img = decode(archive.read(name))
            assert img.shape[:2] == (32,64)
            assert img[16,10,2] > 200 and img[16,50,0] > 200
    page.select_option('#output-format','jxl')
    jxl = run()
    assert jxl.startswith((b'\xff\x0a',b'\x00\x00\x00\x0cJXL '))
    page.context.set_offline(True)
    page.select_option('#output-format','image/png')
    page.set_input_files('#file-input',[originals[0],{'name':'encoded.jxl','mimeType':'image/jxl','buffer':jxl}])
    page.wait_for_selector('#download-zip-btn:enabled')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert len(archive.namelist()) == 2
        assert all(decode(archive.read(name)).shape[:2] == (32,64) for name in archive.namelist())
    assert not errors,errors
    browser.close()
    server.shutdown()
