"""Run with python tests/browser_quality.py using Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from os import environ
import cv2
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

    files = []
    for name in ('astronaut','chelsea'):
        image = cv2.imread(str(Path(__file__).parent/'fixtures'/(name+'.png')))
        files.extend([png(cv2.GaussianBlur(image,(0,0),3),name+'-blur.png'),png(image,name+'.png')])

    def load():
        page.set_input_files('#file-input',files)
        page.wait_for_selector('#download-zip-btn:enabled')
        page.click('#quality-panel > summary')

    load()
    page.click('#quality-install')
    page.wait_for_selector('#quality-run:enabled')
    page.context.set_offline(True)
    page.reload()
    load()
    page.select_option('#review-mark','favorite')
    page.click('#quality-run')
    page.wait_for_function("document.querySelector('#quality-status').textContent.includes('4 de 4 ·')")
    assert page.locator('.batch-meta').filter(has_text='Estética').count() == 4
    assert page.locator('.quality-recommendation').count() == 1
    assert page.input_value('#review-mark') == 'favorite'
    assert page.input_value('#batch-sort') == 'quality:desc'
    page.select_option('#batch-sort','sharpness:desc')
    assert '-blur' not in page.locator('.batch-name').first.inner_text()
    page.select_option('#batch-sort','aesthetic:desc')
    page.get_by_text('Gerenciar lote e exportação', exact=True).click()
    page.click('#batch-similar')
    page.wait_for_selector('#batch-similar:enabled')
    page.select_option('#quality-scope','group')
    assert page.locator('.batch-meta').filter(has_text='Grupo').count() == 4
    assert page.locator('.quality-recommendation').count() == 2
    page.check('#quality-best')
    assert set(page.locator('.batch-name').all_text_contents()) == {'astronaut.png','chelsea.png'}
    page.click('#compress-btn')
    page.wait_for_selector('#download-zip-btn:enabled')
    assert set(page.locator('.batch-name').all_text_contents()) == {'astronaut.png','chelsea.png'}
    assert page.input_value('#review-mark') == 'favorite'
    page.uncheck('#quality-best')
    page.click('#quality-delete')
    page.wait_for_selector('#quality-install:enabled')
    assert page.is_disabled('#quality-run')
    assert all(url.startswith(('http://127.0.0.1:', 'blob:', 'data:')) for url in requests)
    assert not errors, errors
    browser.close()
    server.shutdown()
