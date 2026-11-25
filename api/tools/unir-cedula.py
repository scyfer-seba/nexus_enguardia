"""Frente y reverso de una cédula en UNA página A4 (PDF): frente arriba, reverso abajo.
Acepta JPG/PNG (aplica el giro EXIF de las fotos de celular) o PDF (usa su primera página).
  python unir-cedula.py frente.jpg reverso.jpg salida.pdf
"""
import io, sys
import pymupdf
from PIL import Image, ImageOps

def recortar(img):
    """Quita el borde blanco (hoja escaneada con la cédula al medio)."""
    caja = ImageOps.invert(ImageOps.grayscale(img)).point(lambda p: 255 if p > 40 else 0).getbbox()
    return img.crop(caja) if caja else img

import importlib.util, os
_s = importlib.util.spec_from_file_location('ocr_paginas', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ocr-paginas.py'))
_ocr = importlib.util.module_from_spec(_s); _s.loader.exec_module(_ocr)

def derecha(img):
    """Endereza la cara: se lee en modo «bloque» (--psm 6, que no da vuelta el texto solo) en los dos
    giros posibles y se queda el que se lee mejor. Una foto vertical se prueba a 90° y 270°."""
    g = ImageOps.grayscale(img)
    f = 1600 / max(g.size)
    if f < 1: g = g.resize((round(g.width * f), round(g.height * f)))
    giros = (90, 270) if img.height > img.width else (0, 180)
    mejor = max(giros, key=lambda r: _ocr.puntos(_ocr.tess(g.rotate(r, expand=True), '--psm', '6', *_ocr.IDIOMA)))
    return img.rotate(mejor, expand=True) if mejor else img

def imagen(ruta):
    if ruta.lower().endswith('.pdf'):
        return recortar(Image.open(io.BytesIO(pymupdf.open(ruta)[0].get_pixmap(dpi=200).tobytes('png'))).convert('RGB'))
    img = recortar(ImageOps.exif_transpose(Image.open(ruta)).convert('RGB'))
    return img

def main(frente, reverso, salida):
    W, H, M = 1654, 2339, 90  # A4 a 200 dpi, margen
    hoja = Image.new('RGB', (W, H), 'white')
    alto = (H - 3 * M) // 2
    for i, ruta in enumerate((frente, reverso)):
        img = derecha(imagen(ruta))
        f = min((W - 2 * M) / img.width, alto / img.height)
        img = img.resize((round(img.width * f), round(img.height * f)), Image.LANCZOS)
        hoja.paste(img, ((W - img.width) // 2, M + i * (alto + M) + (alto - img.height) // 2))
    hoja.save(salida, 'PDF', resolution=200.0)

if __name__ == '__main__':
    main(*sys.argv[1:4])
