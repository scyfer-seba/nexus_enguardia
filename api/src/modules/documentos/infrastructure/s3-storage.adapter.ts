import { Injectable } from '@nestjs/common';
import { S3Client, GetObjectCommand, PutObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { AlmacenArchivos } from '../domain/puertos';
import { MIME_PERMITIDOS, TAMANO_MAXIMO_BYTES } from '../../../../packages/domain/documentos.schema';

const VIDA_URL_SUBIDA = 600; // 10 min: suficiente para una carga múltiple
const VIDA_URL_DESCARGA = 300; // 5 min: el enlace no sobrevive a un reenvío de correo

/**
 * Adaptador de almacenamiento. Compatible con AWS S3 y con MinIO para
 * desarrollo local, sin cambiar una línea del dominio.
 *
 * El bucket es privado y sin listado. Todo acceso pasa por una URL firmada de
 * vida corta, de modo que un enlace filtrado deja de servir en minutos.
 */
@Injectable()
export class S3StorageAdapter implements AlmacenArchivos {
  /**
   * DOS clientes, y la diferencia importa.
   *
   * `interno` habla con el almacén desde el servidor: en Docker eso es
   * `http://minio:9000`, un nombre que solo existe dentro de la red de
   * contenedores. Sirve para HEAD, GET y todo lo que hace la API por su
   * cuenta.
   *
   * `firmante` produce las URLs que usará el NAVEGADOR. Si se firmaran con el
   * nombre interno, el usuario recibiría una URL a un host inexistente y toda
   * subida y descarga fallaría —silenciosamente en desarrollo, donde ambos
   * coinciden, y siempre en producción, donde no. `S3_ENDPOINT_PUBLICO` es la
   * dirección por la que el navegador alcanza el almacén.
   *
   * La firma incluye el host, así que no basta con reescribir la URL después:
   * hay que firmarla con el endpoint correcto desde el principio.
   */
  private readonly interno = new S3Client({
    region: process.env.S3_REGION!,
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: !!process.env.S3_ENDPOINT,
  });

  private readonly firmante = new S3Client({
    region: process.env.S3_REGION!,
    endpoint: process.env.S3_ENDPOINT_PUBLICO ?? process.env.S3_ENDPOINT,
    forcePathStyle: !!(process.env.S3_ENDPOINT_PUBLICO ?? process.env.S3_ENDPOINT),
  });

  private readonly bucket = process.env.S3_BUCKET!;

  async urlDeSubida(clave: string, mime: string, tamanoBytes?: number) {
    if (tamanoBytes && tamanoBytes > TAMANO_MAXIMO_BYTES) {
      throw new Error(`El archivo supera el máximo de ${TAMANO_MAXIMO_BYTES} bytes`);
    }
    const url = await getSignedUrl(
      this.firmante,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: clave,
        // La firma incluye el tipo: si el navegador sube otra cosa, S3
        // rechaza la petición. No se exige checksum en la firma porque
        // obligaría al navegador a calcular el SHA-256 del archivo completo
        // antes de subir; la integridad se verifica después con el ETag.
        ContentType: mime,
        // `ContentLength` va DENTRO de la firma: S3 rechaza cualquier PUT
        // cuyo cuerpo no mida exactamente esto. Es la barrera real, porque un
        // cliente modificado puede saltarse la comprobación del navegador
        // pero no puede alterar una firma sin la clave secreta.
        ContentLength: tamanoBytes,
        Metadata: { 'max-bytes': String(TAMANO_MAXIMO_BYTES) },
      }),
      { expiresIn: VIDA_URL_SUBIDA },
    );
    return { url, expiraEn: VIDA_URL_SUBIDA };
  }

  async urlDeDescarga(clave: string, nombreArchivo: string) {
    return getSignedUrl(
      this.firmante,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: clave,
        // Fuerza descarga en vez de render: evita que un SVG o HTML disfrazado
        // se ejecute en el dominio de la aplicación.
        ResponseContentDisposition: `attachment; filename="${sanear(nombreArchivo)}"`,
      }),
      { expiresIn: VIDA_URL_DESCARGA },
    );
  }

  async metadatos(clave: string) {
    const head = await this.interno.send(new HeadObjectCommand({ Bucket: this.bucket, Key: clave }));
    const mime = head.ContentType ?? 'application/octet-stream';
    if (!MIME_PERMITIDOS.includes(mime as (typeof MIME_PERMITIDOS)[number])) {
      throw new Error(`Tipo de archivo no admitido: ${mime}`);
    }
    return {
      tamanoBytes: head.ContentLength ?? 0,
      mime,
      hashSha256: head.ChecksumSHA256 ?? head.ETag!.replaceAll('"', ''),
    };
  }

  /**
   * Comprobación de existencia.
   *
   * Firmar una URL de descarga NO valida que el objeto exista: S3 firma
   * cualquier clave, y el navegador acaba en un XML de error o en una
   * pestaña en blanco. Un HEAD es barato y convierte ese callejón sin salida
   * en un mensaje claro.
   */
  async existe(clave: string): Promise<boolean> {
    try {
      await this.interno.send(new HeadObjectCommand({ Bucket: this.bucket, Key: clave }));
      return true;
    } catch (e: any) {
      // 404/NotFound es la respuesta esperada para un objeto ausente; el
      // resto (403, red caída) sí es un problema y se propaga.
      const codigo = e?.$metadata?.httpStatusCode;
      if (codigo === 404 || e?.name === 'NotFound' || e?.name === 'NoSuchKey') return false;
      throw e;
    }
  }

  /** Subida desde el servidor (el PDF ya pasó por la API para leerlo, p. ej. licencias). */
  async guardar(clave: string, cuerpo: Buffer, mime: string) {
    await this.interno.send(new PutObjectCommand({ Bucket: this.bucket, Key: clave, Body: cuerpo, ContentType: mime }));
  }

  /** Contenido en memoria. Solo lo usa la exportación en ZIP. */
  async leer(clave: string): Promise<Buffer> {
    const r = await this.interno.send(new GetObjectCommand({ Bucket: this.bucket, Key: clave }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
}

/** Nombres de archivo saneados: sin rutas, sin comillas, sin control chars. */
const sanear = (n: string) => n.replace(/[^\w.\- áéíóúñÁÉÍÓÚÑ]/g, '_').slice(0, 120);
