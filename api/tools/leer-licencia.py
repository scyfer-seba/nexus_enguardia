"""Lee una licencia médica electrónica (PDF con texto) y devuelve JSON:
{rut, folio, emision, inicio, dias, termino} con fechas AAAA-MM-DD; o {error}.
Formatos conocidos: formulario FONASA (dígitos sueltos) y el de operador/ISAPRE
(«FECHA EMISION LICENCIA dd Dia mm Mes aa Ano»). Término = inicio + días - 1.
  python leer-licencia.py archivo.pdf      |  python leer-licencia.py --prueba carpeta
"""
import json, re, sys, unicodedata
from datetime import date, timedelta
import pymupdf

def texto(pdf):
    t = ''.join(p.get_text() for p in pymupdf.open(pdf))
    return unicodedata.normalize('NFD', t).encode('ascii', 'ignore').decode().upper()

def plano(pdf):
    return re.sub(r'\s+', '', texto(pdf))

def nombre(pdf, s):
    """Nombre del trabajador para licencias de personas fuera de Nexus (se puede corregir en pantalla)."""
    a = re.search(r'IDENTIFICACIONDELTRABAJADOR([A-Z]+)APELLIDOPATERNO([A-Z]+)APELLIDOMATERNO([A-Z]+)NOMBRES', s)
    if a: return f'{a[3]} {a[1]} {a[2]}'.title()  # formato FONASA: los nombres vienen pegados
    lineas = [x.strip() for x in texto(pdf).splitlines()]
    try:
        i = lineas.index('A.1 IDENTIFICACION DEL TRABAJADOR')
        pat, mat, nom = lineas[i + 1:i + 4]
        return f'{nom} {pat} {mat}'.title()
    except ValueError:
        return None

def leer(pdf):
    s = plano(pdf)
    if len(s) < 200:
        return {'error': 'El PDF no tiene texto (¿es un escaneo?). Ingresa las fechas a mano.'}
    a = re.search(r'NOMBRES(\d{7,8})RUN-([\dK])(\d{8})FECHAOTORGAMIENTO(\d{8})FECHAINICIOREPOSO.*?SEXO(\d{1,3})N\W?DEDIAS', s)
    b = re.search(r'FECHAEMISIONLICENCIA(\d\d)DIA(\d\d)MES(\d\d)ANOFECHAINICIODEREPOSO(\d\d)DIA(\d\d)MES(\d\d)ANONDEDIAS(\d{1,3})', s)
    if a:
        rut = f'{a[1]}-{a[2]}'
        d8 = lambda x: date(int(x[4:]), int(x[2:4]), int(x[:2]))
        emision, inicio, dias = d8(a[3]), d8(a[4]), int(a[5])
    elif b:
        r = re.search(r'A\.1IDENTIFICACIONDELTRABAJADOR\D*?(\d{7,8}-[\dK])', s)
        rut = r[1] if r else None
        emision = date(2000 + int(b[3]), int(b[2]), int(b[1]))
        inicio = date(2000 + int(b[6]), int(b[5]), int(b[4]))
        dias = int(b[7])
    else:
        return {'error': 'No reconocí el formato de la licencia. Ingresa las fechas a mano.'}
    f = re.search(r'FOLIO:(\d{6,}-[\dK])', s) or re.search(r'LICENCIAMEDICAN\W?3(\d{6,}-[\dK])', s)
    termino = inicio + timedelta(days=dias - 1)
    return {'rut': rut, 'nombre': nombre(pdf, s), 'folio': f[1] if f else None, 'emision': emision.isoformat(), 'inicio': inicio.isoformat(),
            'dias': dias, 'termino': termino.isoformat()}

if __name__ == '__main__':
    if sys.argv[1] == '--prueba':
        import glob, os
        for p in sorted(glob.glob(os.path.join(sys.argv[2], '*.pdf'))):
            r = leer(p); print(os.path.basename(p), r)
            m = re.search(r'(\d+) dias', p)
            if m: assert r.get('dias') == int(m[1]), p
    else:
        try: print(json.dumps(leer(sys.argv[1])))
        except Exception as e: print(json.dumps({'error': f'No se pudo leer el PDF: {e}'}))
