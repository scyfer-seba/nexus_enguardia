"""Texto por página de un PDF o imagen, con OCR solo donde hace falta. Salida JSON:
{"paginas": [{"texto": "...", "ocr": true|false}]}
- Página con texto digital: se usa tal cual (instantáneo).
- Página escaneada o foto: 300 dpi en gris, Tesseract; si sale ilegible se prueban los otros giros; las páginas van en paralelo.
  python ocr-paginas.py archivo.pdf|.jpg|.png
"""
import io, json, os, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
import pymupdf
from PIL import Image, ImageOps

TESS = os.environ.get('TESSERACT', r'C:\Program Files\Tesseract-OCR\tesseract.exe')
MAX_PAGINAS = 60
# Modelos propios (con español) junto al script; si no están, los de la instalación de Tesseract (solo inglés).
_TD = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tessdata')
IDIOMA = ['--tessdata-dir', _TD, '-l', 'spa+eng'] if os.path.exists(os.path.join(_TD, 'spa.traineddata')) else ['-l', 'eng']

def tess(img, *args, timeout=40):
    with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as f:
        img.save(f.name)
    try:
        return subprocess.run([TESS, f.name, '-', *args], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=timeout).stdout
    except subprocess.TimeoutExpired:
        return ''
    finally:
        os.unlink(f.name)

def calidad(t):
    """Fracción de palabras «legibles» (letras con vocal). Texto al revés o basura da cerca de 0."""
    ps = re.findall(r'\S+', t)
    if not ps: return 0
    return sum(1 for w in ps if re.fullmatch(r'[A-Za-zÁÉÍÓÚÑáéíóúñ.,:;()]{2,}', w) and re.search(r'[AEIOUaeiou]', w)) / len(ps)

def puntos(t):
    # Palabras legibles + rellenos «<» de la zona MRZ (al revés se leen como «>»).
    return calidad(t) * len(t) + 3 * t.count('<')

def recortar(g):
    """Quita el borde blanco y agranda lo que queda: una cédula chica al medio de una hoja no se lee si no."""
    caja = ImageOps.invert(g).point(lambda p: 255 if p > 40 else 0).getbbox()
    if caja and (caja[2] - caja[0]) * (caja[3] - caja[1]) < 0.6 * g.width * g.height: g = g.crop(caja)
    f = 2000 / max(g.size)
    return g.resize((round(g.width * f), round(g.height * f)), Image.LANCZOS) if f > 1 else g

def bloques(g):
    """Partes separadas por franjas blancas horizontales (p. ej. frente y reverso de cédula en una hoja):
    Tesseract no analiza bien la hoja compuesta, pero sí cada parte."""
    filas = [max(ImageOps.invert(g.crop((0, y, g.width, y + 1))).getextrema()[1], 0) > 60 for y in range(g.height)]
    partes, ini, blanco = [], None, 0
    for y, hay in enumerate(filas + [False] * 40):
        if hay:
            if ini is None: ini = y
            blanco = 0
        elif ini is not None:
            blanco += 1
            if blanco >= 40:
                if y - blanco - ini > 100: partes.append(g.crop((0, ini, g.width, y - blanco + 1)))
                ini = None
    return partes

def ocr(img):
    g0 = recortar(ImageOps.grayscale(img))
    partes = bloques(g0)
    if len(partes) > 1:
        return chr(10).join(ocr_una(recortar(p)) for p in partes)
    return ocr_una(g0)

def ocr_una(g):
    f = 3500 / max(g.size)  # A4 a 300 dpi (3508 px) sin reducir: achicar pierde títulos en escaneos pálidos
    if f < 1: g = g.resize((round(g.width * f), round(g.height * f)), Image.LANCZOS)
    t = tess(g, '--psm', '3', *IDIOMA)
    if calidad(t) >= 0.45 and len(t.strip()) > 150: return t
    # OSD falla en fotos de cédula o escaneos pobres: se prueban los otros giros y se queda el más legible.
    mejor = t
    for r in (180, 90, 270):
        t2 = tess(g.rotate(r, expand=True), '--psm', '3', *IDIOMA)
        if puntos(t2) > puntos(mejor): mejor = t2
    return mejor

def paginas(ruta):
    if not ruta.lower().endswith('.pdf'):
        return [{'texto': ocr(ImageOps.exif_transpose(Image.open(ruta))), 'ocr': True}]
    doc = pymupdf.open(ruta)
    out, faltan = [], []
    for i, p in enumerate(doc):
        if i >= MAX_PAGINAS: break
        t = p.get_text()
        out.append({'texto': t, 'ocr': False})
        if len(t.strip()) < 80: faltan.append(i)
    imgs = {i: Image.open(io.BytesIO(doc[i].get_pixmap(dpi=300).tobytes('png'))) for i in faltan}
    with ThreadPoolExecutor(max_workers=min(4, os.cpu_count() or 2)) as ex:
        for i, t in zip(faltan, ex.map(ocr, [imgs[i] for i in faltan])):
            out[i] = {'texto': t, 'ocr': True}
    return out

if __name__ == '__main__':
    try: print(json.dumps({'paginas': paginas(sys.argv[1])}))
    except Exception as e: print(json.dumps({'error': f'No se pudo leer el archivo: {e}'}))
