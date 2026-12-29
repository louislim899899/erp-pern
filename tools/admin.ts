import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { z } from 'zod';

const config = z.object({
  POWERLIGHT_ADMIN_EMAIL:z.string().email(),
  POWERLIGHT_ADMIN_PASSWORD:z.string().min(12).refine(s=>Buffer.byteLength(s,'utf8')<=72),
}).safeParse(process.env);

async function main() {
  if(!config.success)throw new Error('Set POWERLIGHT_ADMIN_EMAIL and a password of at least 12 characters and no more than 72 UTF-8 bytes.');
  const db=new PrismaClient();
  try {
    const email=config.data.POWERLIGHT_ADMIN_EMAIL.toLowerCase();
    if(await db.user.findUnique({where:{email}}))throw new Error('An account with this email already exists.');
    await db.user.create({data:{email,name:'Powerlight Administrator',role:'ADMIN',passwordHash:await bcrypt.hash(config.data.POWERLIGHT_ADMIN_PASSWORD,12)}});
    console.log('Powerlight administrator created.');
  } finally {await db.$disconnect();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
