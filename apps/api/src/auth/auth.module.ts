import { Global, Module } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { buildAuth, type Auth } from './auth.config'
import { AuthGuard } from './auth.guard'
import { AUTH } from './auth.tokens'

@Global()
@Module({
	providers: [
		{
			provide: AUTH,
			useFactory: (prisma: PrismaService): Promise<Auth> =>
				buildAuth(prisma),
			inject: [PrismaService],
		},
		AuthGuard,
	],
	exports: [AUTH, AuthGuard],
})
export class AuthModule {}
