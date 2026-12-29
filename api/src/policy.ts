import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { type Actor, canManage } from './auth';

export function projectScope(actor: Actor): Prisma.ProjectWhereInput {
  return canManage(actor) ? {} : { memberships: { some: { userId: actor.id } } };
}

export function documentScope(actor: Actor): Prisma.DocumentWhereInput {
  return canManage(actor) ? {} : { project: projectScope(actor) };
}

export async function requireProject(db: Pick<Prisma.TransactionClient, 'project'>, actor: Actor, projectId: string) {
  const record = await db.project.findFirst({ where: { id: projectId, ...projectScope(actor) } });
  if (!record) throw new NotFoundException('Project not found.');
  return record;
}
