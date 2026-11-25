"""Lee la zona MRZ (reverso) de una cédula chilena en PDF/JPG/PNG y devuelve JSON.

  python -P tools/leer-cedula.py <archivo>

Prueba varias escalas/umbrales con Tesseract y se queda con la primera línea 2 que pasa los
dígitos de control de la MRZ (nacimiento, vencimiento) y el DV del RUN. Si nada valida: {"ok": false}.
"""
import io, json, re, subprocess, sys, tempfile, os, time
import pymupdf
from PIL import Image, ImageOps

TESS = os.environ.get('TESSERACT', r'C:\Program Files\Tesseract-OCR\tesseract.exe')

def recortar(img):
    """Sin el borde blanco: una cédula chica al medio de una hoja escaneada."""
    caja = ImageOps.invert(ImageOps.grayscale(img).convert('L')).point(lambda p: 255 if p > 40 else 0).getbbox()
    # Sin margen blanco agregado: con margen, Tesseract toma la tarjeta como una imagen y no lee su texto.
    return img.crop(caja) if caja and (caja[2] - caja[0]) * (caja[3] - caja[1]) < 0.6 * img.width * img.height else img

def imagenes(ruta):
    for img in _imagenes(ruta):
        yield recortar(img.convert('RGB'))

def _imagenes(ruta):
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

def ocr(img, psm, lista=True):
    with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as f:
        img.save(f.name)
    try:
        r = subprocess.run([TESS, f.name, '-', '--psm', str(psm), '-l', 'eng'] + (['-c',
                            'tessedit_char_whitelist=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<'] if lista else []),
                           capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=20)
        return r.stdout.replace(' ', '') if lista else r.stdout.upper()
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
    yield g.rotate(180), 6  # foto al revés: muy común al escanear el reverso
    yield bn(g, 110), 6
    if g.height > g.width:  # foto vertical: de lado
        yield g.rotate(90, expand=True), 6
        yield g.rotate(270, expand=True), 6
    yield bn(g, 140), 11
    yield g, 11
    for giro in (90, 270, 180):  # foto de lado o al revés
        r = g.rotate(giro, expand=True)
        yield r, 6
        yield bn(r, 110), 6
    if max(g.size) <= 2400:
        yield bn(g.resize((g.width * 2, g.height * 2), Image.LANCZOS), 140), 6

MESES = {'ENE': 1, 'FEB': 2, 'MAR': 3, 'ABR': 4, 'MAY': 5, 'JUN': 6, 'JUL': 7, 'AGO': 8, 'SEP': 9, 'SEPT': 9, 'OCT': 10, 'NOV': 11, 'DIC': 12}
RE_RUN = re.compile(r'(\d{1,2})[.,]?(\d{3})[.,]?(\d{3})\s*-\s*([0-9K])')
RE_FECHA = re.compile(r'\b(\d{1,2})\s+(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEPT?|OCT|NOV|DIC)\.?\s+(\d{4})\b')

def anverso(g, fin):
    """Respaldo sin reverso. El anverso tiene hologramas: se lee varias veces en blanco y negro y solo se acepta
    un RUN que salga igual en 2 lecturas o más (un error de OCR pasa el DV 1 de cada 11 veces). Nombres y
    fechas son lo más repetido entre lecturas y quedan marcados para revisar."""
    from collections import Counter
    runs, fechas, aps, nos = Counter(), Counter(), Counter(), Counter()
    palabras = lambda l: ' '.join(w for w in re.sub(r'[^A-ZÑ ]', ' ', l).split() if len(w) >= 2)
    for u in (150, 130, 170):
        for psm in (11, 4):
            if time.monotonic() > fin: break
            txt = ocr(g.point(lambda p, u=u: 255 if p > u else 0), psm, lista=False)
            for m in RE_RUN.finditer(txt):
                n = ''.join(m.groups()[:3])
                if dv_rut(n) == m.group(4): runs[f'{int(n)}-{m.group(4)}'] += 1
            for d, mes, a in RE_FECHA.findall(txt):
                fechas[f'{a}-{MESES[mes]:02d}-{int(d):02d}'] += 1
            lin = [l.strip() for l in txt.splitlines() if l.strip()]
            for i, l in enumerate(lin):
                if 'APELLIDO' in l:
                    ap = ' '.join(x for x in (palabras(y) for y in lin[i + 1:i + 3]) if x and 'NOMBRE' not in x)
                    if ap: aps[ap] += 1
                if 'NOMBRES' in l and i + 1 < len(lin):
                    no = palabras(lin[i + 1])
                    if no and 'NACIONAL' not in no: nos[no] += 1
    run = next((r for r, n in runs.most_common() if n >= 2), None)
    if not run: return None
    fs = sorted(fechas)  # nacimiento < emisión < vencimiento
    hoy = time.strftime('%Y-%m-%d')
    nac = next((f for f in fs if f < str(int(hoy[:4]) - 15)), None)
    venc = next((f for f in reversed(fs) if f > hoy), None)
    return {'ok': True, 'fuente': 'anverso', 'revisar': True, 'rut': run,
            'fechaNacimiento': nac, 'vencimientoCedula': venc, 'sexo': None, 'nacionalidad': None,
            'apellidos': aps.most_common(1)[0][0].title() if aps else '', 'nombres': nos.most_common(1)[0][0].title() if nos else '',
            'nombreCortado': False}

def main(ruta, limite=12):
    fin = time.monotonic() + limite  # reverso hasta 12 s + anverso hasta 15 s: muy por debajo del corte de 90 s
    for img in imagenes(ruta):
        for im, psm in intentos(ajustar(img)):
            if time.monotonic() > fin:
                break
            r = analizar(ocr(im, psm))
            if r: return r
    for img in imagenes(ruta):  # sin reverso legible: intentar con el anverso
        r = anverso(ajustar(img), time.monotonic() + 15)
        if r: return r
    return {'ok': False}

if __name__ == '__main__':
    print(json.dumps(main(sys.argv[1]), ensure_ascii=False))
