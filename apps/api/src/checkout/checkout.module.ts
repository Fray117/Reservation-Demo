import { Module } from '@nestjs/common'
import { SeatsModule } from '../seats/seats.module'
import { CheckoutController } from './checkout.controller'
import { CheckoutService } from './checkout.service'
import { StripeClient } from './stripe.client'

@Module({
	imports: [SeatsModule],
	controllers: [CheckoutController],
	providers: [CheckoutService, StripeClient],
	exports: [StripeClient],
})
export class CheckoutModule {}
