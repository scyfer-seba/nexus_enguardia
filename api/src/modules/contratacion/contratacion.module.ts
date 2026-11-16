import { Module } from '@nestjs/common';
import { ContratacionController } from './contratacion.controller';

@Module({ controllers: [ContratacionController] })
export class ContratacionModule {}
