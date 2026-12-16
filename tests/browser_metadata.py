"""Run with python tests/browser_metadata.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread
from hashlib import sha256
from json import loads
from struct import pack
from zlib import crc32
from zipfile import ZipFile
from io import BytesIO
from base64 import b64decode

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
    page.evaluate("""() => {
        const active = new Set();
        const create = URL.createObjectURL.bind(URL);
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = blob => {
            const url = create(blob);
            active.add(url);
            return url;
        };
        URL.revokeObjectURL = url => { active.delete(url); revoke(url); };
        const terminate = Worker.prototype.terminate;
        let terminated = 0;
        Worker.prototype.terminate = function () { terminated++; terminate.call(this); };
        window.addEventListener('pagehide', () => {
            sessionStorage.remaining = active.size;
            sessionStorage.terminated = terminated;
        });
    }""")
    jpeg = b64decode(page.evaluate("""() => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        for (const [i, color] of ['red','lime','blue','white'].entries()) {
            ctx.fillStyle = color;
            ctx.fillRect(i % 2 * 150, Math.floor(i / 2) * 75, 150, 75);
        }
        return canvas.toDataURL('image/jpeg').split(',')[1];
    }"""))
    xmp = (b'http://ns.adobe.com/xap/1.0/\0'
           b'<rdf:Description exif:GPSLatitude="23,33S" exif:GPSLongitude="46,38W" '
           b'aux:SerialNumber="SN123"><dc:description><rdf:li>=1+2</rdf:li></dc:description></rdf:Description>')
    tiff = b'II*\0' + pack('<IH', 8, 3) + pack('<HHII', 0x010f, 2, 6, 50)
    tiff += pack('<HHII', 0x0112, 3, 1, 6)
    tiff += pack('<HHII', 0x0132, 2, 20, 56) + bytes(4) + b'Canon\0' + b'2025:12:31 23:00:00\0'
    exif = b'Exif\0\0' + tiff
    tagged = jpeg[:2] + b''.join(b'\xff\xe1' + pack('>H', len(payload) + 2) + payload
                                  for payload in [exif, xmp]) + jpeg[2:]
    page.set_input_files('#file-input', [
        {'name': 'camera.jpg', 'mimeType': 'image/jpeg', 'buffer': tagged},
        {'name': 'plain.jpg', 'mimeType': 'image/jpeg', 'buffer': jpeg},
    ])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.click('.image-analysis > summary')
    page.click('#inspect-image')
    page.wait_for_selector('#metadata-table table', timeout=5000)
    assert 'GPS' in page.inner_text('#metadata-warning')
    assert 'número de série' in page.inner_text('#metadata-warning')
    assert '23,33S' in page.inner_text('#metadata-table')
    assert page.inner_text('#metadata-caption') == 'Canon'

    page.click('#orientation-panel summary')
    page.wait_for_selector('#orientation-grid canvas')
    assert '90° à direita' in page.inner_text('#orientation-grid [aria-current]')
    corners = page.locator('#orientation-grid canvas').evaluate_all("""nodes => nodes.map(c => {
        const ctx = c.getContext('2d');
        return [[.25,.25],[.75,.25],[.25,.75],[.75,.75]].map(([x,y]) => {
            const [r,g,b] = ctx.getImageData(c.width*x,c.height*y,1,1).data;
            return r > 128 ? (g > 128 ? 'W' : 'R') : g > 128 ? 'G' : 'B';
        }).join('');
    })""")
    assert corners == ['RGBW','GRWB','WBGR','BWRG','RBGW','BRWG','WGBR','GWRB'], corners

    def download(selector):
        with page.expect_download() as event:
            page.click(selector)
        return event.value.path().read_bytes()

    report = loads(download('#export-metadata'))
    assert report['sha256'] == sha256(tagged).hexdigest()
    assert report['output']['sha256'] == sha256(download('#download-btn')).hexdigest()
    assert not report['output']['privacyRisk']['hasGPS']
    assert not report['output']['privacyRisk']['hasSerialNumber']
    csv = download('#metadata-csv').decode('utf-8-sig')
    assert "'=1+2" in csv and 'SN123' in csv and 'Canon' in csv
    page.select_option('#batch-gps-filter', 'yes')
    page.wait_for_function("document.querySelectorAll('.batch-item').length === 1", timeout=5000)
    assert 'camera.jpg' in page.inner_text('#batch-grid')
    page.click('#tag-editor summary')
    page.check('#tag-camera')
    page.fill('#tag-hours', '2')
    page.fill('#tag-Artist', 'Lúcia')
    page.fill('#tag-Copyright', '© 2026')
    page.fill('#tag-XPKeywords', 'céu; azul')
    page.fill('#tag-ImageDescription', 'Dia claro')
    edited = download('#tag-lossless')
    assert edited[edited.index(b'\xff\xda'):] == jpeg[jpeg.index(b'\xff\xda'):]
    assert b'23,33S' not in edited and b'SN123' not in edited
    assert b'Canon' in edited and 'Lúcia'.encode() in edited
    page.select_option('#batch-gps-filter', '')
    page.locator('#batch-rename-pattern').evaluate("e => e.closest('details').open = true")
    page.fill('#batch-rename-pattern', '{data}-{camera}-{seq}')
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert '2026-01-01-Canon-001.webp' in archive.namelist(), archive.namelist()
        assert 'sem-data-sem-camera-002.webp' in archive.namelist()
    page.click('#inspect-image')
    updated = loads(download('#export-metadata'))
    assert updated['output']['exif']['DateTime'] == '2026:01:01 01:00:00'
    assert updated['output']['exif']['Artist'] == 'Lúcia'
    assert updated['output']['exif']['Copyright'] == '© 2026'
    assert updated['output']['exif']['XPKeywords'] == 'céu; azul'
    assert updated['output']['exif']['ImageDescription'] == 'Dia claro'
    assert not updated['output']['privacyRisk']['hasGPS']
    assert page.evaluate("async () => { await document.querySelector('[data-comp-after]').decode(); return true; }")
    page.select_option('#output-format', 'image/png')
    old_history = page.locator('.history-row').count()
    page.check('#journalism-mode')
    page.wait_for_selector('#download-zip-btn:enabled', timeout=10000)
    assert page.locator('#tag-editor').is_hidden()
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        assert archive.namelist() == ['imagem-001.png', 'imagem-002.png'], archive.namelist()
        assert all(entry.date_time == (2022, 1, 1, 0, 0, 0) for entry in archive.infolist())
        assert 'Lúcia'.encode() not in archive.read('imagem-001.png')
    assert page.locator('.history-row').count() == old_history
    page.click('#inspect-image')
    private = loads(download('#export-metadata'))
    assert not private['output']['exif'] and not private['output']['privacyRisk']['hasGPS']
    assert page.evaluate("""async () => {
        const image = document.querySelector('[data-comp-after]');
        await image.decode();
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(10,10,20,20).data;
        return new Set(pixels.filter((v,i) => i%4 === 0)).size > 1;
    }""")
    page.uncheck('#journalism-mode')
    page.wait_for_selector('#download-zip-btn:enabled')
    png = b64decode(page.evaluate("""() => document.createElement('canvas').toDataURL().split(',')[1]"""))

    def chunk(value):
        return pack('>I', len(value)) + b'tEXt' + value + pack('>I', crc32(b'tEXt' + value))

    expected = png[:33] + chunk(b'Author\0Jane') + png[33:]
    prompted = expected[:33] + chunk(b'parameters\0morning light\nSteps: 10') + expected[33:]
    page.set_input_files('#file-input', {'name': 'prompt.png', 'mimeType': 'image/png', 'buffer': prompted})
    page.wait_for_function("document.querySelector('#batch-section').hidden && !document.querySelector('#inspect-image').disabled")
    page.click('#inspect-image')
    page.wait_for_selector('#metadata-clean:visible')
    assert 'morning light' in page.inner_text('#metadata-table')
    assert download('#metadata-clean') == expected
    old_url = page.locator('[data-comp-before]').get_attribute('src')
    assert old_url.startswith('blob:')
    with page.expect_navigation(wait_until='load'):
        page.click('#clear-session')
    assert page.is_hidden('#workspace')
    assert page.input_value('#tag-Artist') == ''
    assert page.evaluate("sessionStorage.remaining") == '0'
    assert int(page.evaluate("sessionStorage.terminated")) > 0
    assert not page.evaluate("url => fetch(url).then(() => true, () => false)", old_url)
    assert not errors, errors
    browser.close()
    server.shutdown()
