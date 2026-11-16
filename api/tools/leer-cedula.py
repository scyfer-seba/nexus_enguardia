"""Lee la zona MRZ (reverso) de una cédula chilena en PDF/JPG/PNG y devuelve JSON.

  python -P tools/leer-cedula.py <archivo>

Prueba varias escalas/umbrales con Tesseract y se queda con la primera línea 2 que pasa los
dígitos de control de la MRZ (nacimiento, vencimiento) y el DV del RUN. Si nada valida: {"ok": false}.
"""
import io, json, re, subprocess, sys, tempfile, os, time
import pymupdf
from PIL import Image, ImageOps

TESS = os.environ.get('TESSERACT', r'C:\Program Files\Tesseract-OCR\tesseract.exe')

def imagenes(ruta):
    if ruta.lower().endswith('.pdf'):
        for p in pymupdf.open(ruta):
            yield Image.open(io.BytesIO(p.get_pixmap(dpi=300).tobytes('png')))
    else:
        yield ImageOps.exif_transpose(Image.open(ruta))  # fotos de celular: aplicar el giro guardado en EXIF

def ajustar(img, lado=2400):
    """Gris y tamaño razonable: las fotos de 4000 px no leen mejor y hacen cada pasada mucho más lenta."""
    g = ImageOps.grayscale(img)
    f = lado / max(g.size)
    return g.resize((round(g.width * f), round(g.height * f)), Image.LANCZOS) if f < 1 or max(g.size) < 1400 else g

def ocr(img, psm):
    with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as f:
        img.save(f.name)
    try:
        r = subprocess.run([TESS, f.name, '-', '--psm', str(psm), '-l', 'eng', '-c',
                            'tessedit_char_whitelist=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<'],
                           capture_output=True, text=True, timeout=20)
        return r.stdout.replace(' ', '')
    finally:
        os.unlink(f.name)

def cd(s):  # dígito de control ICAO 9303
    v = lambda c: int(c) if c.isdigit() else (0 if c == '<' else ord(c) - 55)
    return str(sum(v(c) * (7, 3, 1)[i % 3] for i, c in enumerate(s)) % 10)

def dv_rut(n):
    s, m = 0, 2
    for c in reversed(n):
        s += int(c) * m; m = 2 if m == 7 else m + 1
    r = 11 - s % 11
    return {11: '0', 10: 'K'}.get(r, str(r))

L2 = re.compile(r'(\d{6})(\d)([MF<])(\d{6})(\d)([A-Z]{3})(\d{7,8})<?([0-9K])')

def fecha(yymmdd, futuro):
    yy, mm, dd = int(yymmdd[:2]), yymmdd[2:4], yymmdd[4:]
    siglo = 2000 if (futuro or yy <= 30) else 1900
    if not futuro and 2000 + yy > 2026: siglo = 1900
    return f'{siglo + yy}-{mm}-{dd}'

def analizar(texto):
    lineas = [l for l in texto.splitlines() if l.strip()]
    for i, l in enumerate(lineas):
        m = L2.search(l)
        if not m: continue
        nac, cnac, sexo, venc, cvenc, pais, run, dv = m.groups()
        if cd(nac) != cnac or cd(venc) != cvenc or dv_rut(run) != dv: continue
        nombre = next((x for x in lineas[i + 1:i + 3] if '<<' in x and not any(ch.isdigit() for ch in x)), '')
        ap, _, no = nombre.partition('<<')
        limpia = lambda s: ' '.join(w for w in s.split('<') if w).title()
        return {'ok': True, 'rut': f'{int(run)}-{dv}', 'fechaNacimiento': fecha(nac, False),
                'vencimientoCedula': fecha(venc, True), 'sexo': sexo, 'nacionalidad': pais,
                'apellidos': limpia(ap), 'nombres': limpia(no),
                # La MRZ trae 30 caracteres: si se llenó, el nombre pudo quedar cortado (ej. «Fabiola Eulog»).
                'nombreCortado': len(nombre) >= 30 and not nombre.endswith('<')}
    return None

def intentos(g):
    """Del más probable al menos. Cada pasada tarda ~1 s; el umbral (blanco/negro) rescata fotos con brillo o sombra."""
    bn = lambda im, u: im.point(lambda p: 255 if p > u else 0)
    yield g, 6
    yield bn(g, 110), 6
    yield bn(g, 140), 11
    yield g, 11
    for giro in (90, 270, 180):  # foto de lado o al revés
        r = g.rotate(giro, expand=True)
        yield r, 6
        yield bn(r, 110), 6
    if max(g.size) <= 2400:
        yield bn(g.resize((g.width * 2, g.height * 2), Image.LANCZOS), 140), 6

def main(ruta, limite=25):
    fin = time.monotonic() + limite  # la API corta a los 90 s; mejor responder «no se pudo leer» a tiempo
    for img in imagenes(ruta):
        for im, psm in intentos(ajustar(img)):
            if time.monotonic() > fin:
                return {'ok': False, 'motivo': 'tiempo'}
            r = analizar(ocr(im, psm))
            if r: return r
    return {'ok': False}

if __name__ == '__main__':
    print(json.dumps(main(sys.argv[1]), ensure_ascii=False))
