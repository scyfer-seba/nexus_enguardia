import { Injectable } from '@nestjs/common';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { AlmacenDocx } from '../domain/puertos';

const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const VIDA_URL_DESCARGA = 300;

/**
 * Almacén propio del generador. No reutiliza el `AlmacenArchivos` de documentos
 * porque aquél solo firma URLs de subida directa para el navegador y solo
 * admite PDF/JPG/PNG; aquí la API escribe el .docx que ella misma produjo.
 * Mismo bucket y credenciales.
 */
@Injectable()
export class S3AlmacenDocx implements AlmacenDocx {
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

  async guardar(clave: string, contenido: Buffer): Promise<void> {
    await this.interno.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: clave, Body: contenido, ContentType: MIME_DOCX }),
    );
  }

  async leer(clave: string): Promise<Buffer> {
    const r = await this.interno.send(new GetObjectCommand({ Bucket: this.bucket, Key: clave }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async urlDeDescarga(clave: string, nombreArchivo: string): Promise<string> {
    return getSignedUrl(
      this.firmante,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: clave,
        ResponseContentDisposition: `attachment; filename="${nombreArchivo.replace(/[^\w.\- ]/g, '_').slice(0, 120)}"`,
      }),
      { expiresIn: VIDA_URL_DESCARGA },
    );
  }
}
