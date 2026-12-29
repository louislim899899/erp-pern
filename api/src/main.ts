import 'reflect-metadata';
import { ArgumentsHost, BadRequestException, Catch, ExceptionFilter, HttpException, Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import helmet from 'helmet';
import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { AuthModule } from './auth';
import { DatabaseModule } from './db';
import { WorkspaceModule } from './workspace';
import { CommercialModule } from './commercial';
import { FinanceModule } from './finance';
import { InventoryModule } from './inventory';
import { OverviewModule } from './overview';
import { WorkforceModule } from './workforce';
import { InvoiceIntakeModule } from './invoice-intake';

@Catch()
class Errors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<express.Response>();
    if (error instanceof HttpException) {
      const details = error.getResponse();
      response.status(error.getStatus()).json(typeof details === 'string' ? { message: details } : details);
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002','P2003','P2025','P2034'].includes(error.code)) {
      response.status(409).json({ message: 'This change conflicts with an existing or recently updated record.' });
      return;
    }
    Logger.error(error instanceof Error ? error.name : 'Unexpected error', 'HTTP');
    response.status(500).json({ message: 'The request could not be completed.' });
  }
}

@Module({ imports: [DatabaseModule, AuthModule, WorkspaceModule, CommercialModule, FinanceModule, InventoryModule, OverviewModule, WorkforceModule, InvoiceIntakeModule] })
class AppModule {}

async function bootstrap() {
  if (!process.env.DATABASE_URL || !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || !process.env.WEB_ORIGIN) {
    throw new BadRequestException('Configure DATABASE_URL, WEB_ORIGIN and a JWT_SECRET of at least 32 characters.');
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.use(helmet({
    contentSecurityPolicy: {
      directives: { imgSrc: ["'self'", 'data:'], styleSrc: ["'self'", "'unsafe-inline'"], upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null },
    },
  }));
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const web = resolve(process.env.WEB_DIST || 'web/dist');
  if (existsSync(resolve(web, 'index.html'))) {
    app.use(express.static(web, { index: false }));
    app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (!/^\/api(?:\/|$)/.test(req.path) && req.method === 'GET' && req.accepts('html')) return res.sendFile(resolve(web, 'index.html'));
      next();
    });
  }
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new Errors());
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT || 3001), process.env.HOST || '127.0.0.1');
}
void bootstrap();
