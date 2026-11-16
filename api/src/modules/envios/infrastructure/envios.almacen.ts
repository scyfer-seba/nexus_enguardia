import { Injectable } from '@nestjs/common';
import { S3Client, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Readable } from 'node:stream';

const VIDA_URL_SUBIDA = 3600;

/** Mismo bucket que el resto, bajo el prefijo `envios/` (que el respaldo diario no copia). */
@Injectable()
export class AlmacenEnvios {
  private readonly interno = new S3Client({
    region: process.env.S3_REGION!, endpoint: process.env.S3_ENDPOINT, forcePathStyle: !!process.env.S3_ENDPOINT,
  });
  // Firma contra el endpoint público: la subida pasa por el proxy `/enguardia-documentos` del servidor web.
  private readonly firmante = new S3Client({
    region: process.env.S3_REGION!, endpoint: process.env.S3_ENDPOINT_PUBLICO ?? process.env.S3_ENDPOINT,
    forcePathStyle: !!(process.env.S3_ENDPOINT_PUBLICO ?? process.env.S3_ENDPOINT),
  });
  private readonly bucket = process.env.S3_BUCKET!;

  urlDeSubida(clave: string, mime: string, tamanoBytes: number) {
    // ContentLength va dentro de la firma: S3 rechaza un cuerpo de otro tamaño.
    return getSignedUrl(this.firmante, new PutObjectCommand({ Bucket: this.bucket, Key: clave, ContentType: mime, ContentLength: tamanoBytes }), { expiresIn: VIDA_URL_SUBIDA });
  }
  async tamano(clave: string): Promise<number | null> {
    try { return (await this.interno.send(new HeadObjectCommand({ Bucket: this.bucket, Key: clave }))).ContentLength ?? null; }
    catch { return null; }
  }
  async leer(clave: string): Promise<Readable> {
    return (await this.interno.send(new GetObjectCommand({ Bucket: this.bucket, Key: clave }))).Body as Readable;
  }
  async eliminar(clave: string) {
    await this.interno.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: clave }));
  }
}
