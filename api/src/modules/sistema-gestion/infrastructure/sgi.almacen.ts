import { Injectable } from '@nestjs/common';
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const ALMACEN_SGI = Symbol('AlmacenArchivosSgi');

const VIDA_URL_DESCARGA = 300;

export interface AlmacenSgi {
  guardar(clave: string, contenido: Buffer, mime: string): Promise<void>;
  eliminar(clave: string): Promise<void>;
  leer(clave: string): Promise<Buffer>;
  urlDeDescarga(clave: string, nombreArchivo: string): Promise<string>;
}

/**
 * Almacén de los archivos adjuntos a los documentos del SGI. Mismo bucket y
 * credenciales que el resto; el `firmante` usa `S3_ENDPOINT_PUBLICO`, que apunta
 * al proxy de Vite (`/enguardia-documentos`), igual que el generador.
 */
@Injectable()
export class S3AlmacenSgi implements AlmacenSgi {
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

  async guardar(clave: string, contenido: Buffer, mime: string): Promise<void> {
    await this.interno.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: clave, Body: contenido, ContentType: mime }),
    );
  }

  async leer(clave: string): Promise<Buffer> {
    const r = await this.interno.send(new GetObjectCommand({ Bucket: this.bucket, Key: clave }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async eliminar(clave: string): Promise<void> {
    await this.interno.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: clave }));
  }

  async urlDeDescarga(clave: string, nombreArchivo: string): Promise<string> {
    return getSignedUrl(
      this.firmante,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: clave,
        // filename (ASCII, para navegadores viejos) + filename* (UTF-8): conserva tildes y la Ñ del nombre.
        ResponseContentDisposition:
          `attachment; filename="${nombreArchivo.replace(/[^\w.\- ]/g, '_').slice(0, 160)}"; filename*=UTF-8''${encodeURIComponent(nombreArchivo.slice(0, 160))}`,
      }),
      { expiresIn: VIDA_URL_DESCARGA },
    );
  }
}
