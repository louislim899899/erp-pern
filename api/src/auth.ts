import {
  Body, CanActivate, Controller, createParamDecorator, ExecutionContext, Get, Global,
  HttpCode, Inject, Injectable, Module, Post, Req, Res, SetMetadata, UnauthorizedException,
  ForbiddenException, HttpException, HttpStatus,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Database } from './db';
import { input } from './input';

const COOKIE = 'powerlight_session';
const HOURS = 8;
const issuer = 'powerlight-erp';
const cookieOptions = () => ({
  httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const,
  path: '/api', maxAge: HOURS * 3600 * 1000,
});
export const Public = () => SetMetadata('public', true);
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export type Actor = { id: string; name: string; email: string; role: Role; sessionId: string };
type ActorRequest = Request & { actor?: Actor };
export const Current = createParamDecorator((_, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<ActorRequest>().actor);
export const canManage = (actor: Actor) => actor.role === 'ADMIN' || actor.role === 'MANAGER';

@Injectable()
class SessionGuard implements CanActivate {
  constructor(@Inject(Database) private db: Database, @Inject(JwtService) private jwt: JwtService, @Inject(Reflector) private reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext) {
    const request = ctx.switchToHttp().getRequest<ActorRequest>();
    if (!['GET','HEAD','OPTIONS'].includes(request.method) &&
      (request.get('x-powerlight-request') !== '1' || (request.get('origin') && request.get('origin') !== process.env.WEB_ORIGIN))) {
      throw new ForbiddenException('Request origin could not be verified.');
    }
    if (this.reflector.getAllAndOverride('public', [ctx.getHandler(), ctx.getClass()])) return true;
    const cookie = request.headers.cookie?.split(/; */).find(v => v.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
    if (!cookie) throw new UnauthorizedException('Sign in to continue.');
    let sessionId: string;
    let sub: string;
    try {
      const payload = await this.jwt.verifyAsync<{ sid: string; sub: string }>(cookie, { algorithms: ['HS256'], issuer, audience: issuer });
      sessionId = z.string().uuid().parse(payload.sid);
      sub = z.string().uuid().parse(payload.sub);
    } catch {
      throw new UnauthorizedException('Your session has ended.');
    }
    const session = await this.db.session.findUnique({
      where: { id: sessionId },
      include: { user: { select: { id: true, name: true, email: true, role: true, active: true } } },
    });
    if (!session?.user.active || session.userId !== sub || session.expiresAt <= new Date()) {
      throw new UnauthorizedException('Your session has ended.');
    }
    const { active: _, ...user } = session.user;
    request.actor = { ...user, sessionId };
    const roles = this.reflector.getAllAndOverride<Role[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    if (roles && !roles.includes(user.role)) throw new ForbiddenException('You do not have access to this action.');
    return true;
  }
}

@Controller('auth')
class AuthController {
  private attempts = new Map<string, { until: number; count: number }>();
  private readonly dummyHash = bcrypt.hash('placeholder-account-powerlight', 12);

  constructor(@Inject(Database) private db: Database, @Inject(JwtService) private jwt: JwtService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const data = input(z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(72) }).strict(), body);
    const ip = request.ip || 'local';
    const now = Date.now();
    for (const [key, value] of this.attempts) if (value.until <= now) this.attempts.delete(key);
    const window = this.attempts.get(ip) ?? { until: now + 600000, count: 0 };
    if (++window.count > 20 || this.attempts.size >= 10000) throw new HttpException('Too many sign-in attempts. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    this.attempts.set(ip, window);
    const user = await this.db.user.findUnique({ where: { email: data.email.toLowerCase() } });
    const match = await bcrypt.compare(data.password, user?.passwordHash ?? await this.dummyHash);
    if (!match || !user?.active) throw new UnauthorizedException('Invalid email or password.');
    await this.db.session.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date(now) } } });
    const session = await this.db.session.create({ data: { userId: user.id, expiresAt: new Date(now + HOURS * 3600000) } });
    const token = await this.jwt.signAsync({ sid: session.id }, { subject: user.id, issuer, audience: issuer, algorithm: 'HS256', expiresIn: '8h' });
    response.cookie(COOKIE, token, cookieOptions());
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  }

  @Get('me')
  me(@Current() actor: Actor) {
    const { sessionId: _, ...profile } = actor;
    return profile;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Current() actor: Actor, @Res({ passthrough: true }) response: Response) {
    await this.db.session.deleteMany({ where: { id: actor.sessionId } });
    const { maxAge: _, ...options } = cookieOptions();
    response.clearCookie(COOKIE, options);
  }
}

@Global()
@Module({
  imports: [JwtModule.registerAsync({ useFactory: () => ({ secret: process.env.JWT_SECRET }) })],
  providers: [{ provide: APP_GUARD, useClass: SessionGuard }],
  controllers: [AuthController],
})
export class AuthModule {}
