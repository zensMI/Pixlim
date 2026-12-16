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
    jpeg = b64decode(page.evaluate("""() => {
        const canvas = document.createElement('canvas');
        return canvas.toDataURL('image/jpeg').split(',')[1];
    }"""))
    xmp = (b'http://ns.adobe.com/xap/1.0/\0'
           b'<rdf:Description exif:GPSLatitude="23,33S" exif:GPSLongitude="46,38W" '
           b'aux:SerialNumber="SN123"><dc:description><rdf:li>=1+2</rdf:li></dc:description></rdf:Description>')
    tiff = b'II*\0' + pack('<IH', 8, 1) + pack('<HHII', 0x010f, 2, 6, 26) + bytes(4) + b'Canon\0'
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
    assert not errors, errors
    browser.close()
    server.shutdown()
