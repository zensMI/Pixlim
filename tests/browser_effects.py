"""Run with python tests/browser_effects.py using Playwright and Chromium."""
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
    image[:, ::2] = 210
    page.set_default_timeout(20000)
    page.set_input_files('#file-input', [png(image, 'a.png'), png(image, 'b.png')])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.click('#effects-panel summary')
    for op in ['windowFrame', 'reflection', 'brightness']:
        page.select_option('#effects-type', op)
        page.click('#effects-add')
    page.fill('#effects-name', 'Vitrine')
    page.click('#effects-save')
    page.reload()
    page.set_input_files('#file-input', [png(image, f'item{i}.png') for i in range(20)])
    page.wait_for_selector('#download-zip-btn:enabled')
    page.select_option('#output-format', 'image/png')
    page.click('#effects-panel summary')
    page.click('#effects-load')
    assert page.locator('#effects-list li').count() == 3

    def run():
        page.click('#compress-btn')
        page.wait_for_selector('#download-zip-btn:enabled')

    run()
    with ZipFile(BytesIO(download('#download-zip-btn'))) as archive:
        files = [name for name in archive.namelist() if name.endswith('.png')]
        assert len(files) == 20, files
        for name in files:
            result = decode(archive.read(name))
            assert result.shape == (153, 128, 4), result.shape
            assert result[50, 1, 0] > 90 and result[-1, 1, 3] == 0
    page.click('#effects-clear')
    run()
    page.click('#restore-panel summary')
    page.select_option('#restore-tool', 'mosaic')
    page.fill('#restore-brush', '10')
    page.locator('#restore-after').scroll_into_view_if_needed()
    box = page.locator('#restore-after').bounding_box()
    x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
    page.mouse.move(x-35, y)
    page.mouse.down()
    page.mouse.move(x+35, y, steps=4)
    page.mouse.up()
    run()
    result = decode(download('#download-btn'))
    assert np.all(result[48, 32:96, 0] == 140), result[48, :, 0]
    assert np.array_equal(result[10, :, 0], image[10, :, 0])
    frames_zip = page.evaluate("""async () => {
      const { processImage } = await import('/src/core/process-image.js');
      const frames = [40, 80].map(value => {
        const data = new Uint8ClampedArray(32 * 16 * 4).fill(value);
        for (let i = 3; i < data.length; i += 4) data[i] = 255;
        return { data, width: 32, height: 16, delayMs: 100 };
      });
      const { blob } = await processImage(null, 'quality', {
        requestedFormat: 'animation-frames', capturedFrames: { frames, plays: 1 },
        steps: [{ op: 'windowFrame', theme: 'mac' }, { op: 'brightness', amount: 20 }]
      });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    }""")
    with ZipFile(BytesIO(bytes(frames_zip))) as archive:
        frames = [decode(archive.read(name)) for name in archive.namelist()]
        assert [frame.shape[:2] for frame in frames] == [(24, 32), (24, 32)]
        assert [frame[10, 10, 0] for frame in frames] == [91, 131]
    assert not errors, errors
    browser.close()
    server.shutdown()
