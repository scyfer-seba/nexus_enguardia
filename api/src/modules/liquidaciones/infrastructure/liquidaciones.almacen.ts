import { Injectable } from '@nestjs/common';
import { S3Client, DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const ALMACEN_LIQUIDACION = Symbol('AlmacenArchivosLiquidacion');

const VIDA_URL_DESCARGA = 300;

export interface AlmacenLiquidacion {
  guardar(clave: string, contenido: Buffer, mime: string): Promise<void>;
  leer(clave: string): Promise<Buffer>;
  urlDeDescarga(clave: string, nombreArchivo: string): Promise<string>;
  eliminar(clave: string): Promise<void>;
}

/**
 * Mismo bucket y credenciales que el resto (ver `sistema-gestion/infrastructure/sgi.almacen.ts`,
 * de donde se calca este archivo). El firmante usa `S3_ENDPOINT_PUBLICO`, que
 * apunta al servidor web (`serve-prod.js`, proxy `/enguardia-documentos`).
 */
@Injectable()
export class S3AlmacenLiquidacion implements AlmacenLiquidacion {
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

  async urlDeDescarga(clave: string, nombreArchivo: string): Promise<string> {
    return getSignedUrl(
      this.firmante,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: clave,
        ResponseContentDisposition: `attachment; filename="${nombreArchivo.replace(/[^\w.\- ]/g, '_').slice(0, 160)}"`,
      }),
      { expiresIn: VIDA_URL_DESCARGA },
    );
  }

  async eliminar(clave: string): Promise<void> {
    await this.interno.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: clave }));
  }
}
