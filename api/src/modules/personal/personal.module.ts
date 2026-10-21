import { Module } from '@nestjs/common';
import { PersonalController } from './personal.controller';
import { PrismaService } from '../../common/tenant/prisma.service';

@Module({ controllers: [PersonalController], providers: [PrismaService] })
export class PersonalModule {}
