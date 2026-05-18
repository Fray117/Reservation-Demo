import { Module } from '@nestjs/common'
import { CacheModule } from '@nestjs/cache-manager'
import { PrismaModule } from './prisma/prisma.module'
import { AuthModule } from './auth/auth.module'
import { SeatsModule } from './seats/seats.module'
import { CheckoutModule } from './checkout/checkout.module'
import { WebhooksModule } from './webhooks/webhooks.module'
import { ReservationsModule } from './reservations/reservations.module'

@Module({
	imports: [
		CacheModule.register({ isGlobal: true }),
		PrismaModule,
		AuthModule,
		SeatsModule,
		CheckoutModule,
		WebhooksModule,
		ReservationsModule,
	],
})
export class AppModule {}
