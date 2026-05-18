import { Module } from '@nestjs/common'
import { CheckoutModule } from '../checkout/checkout.module'
import { StripeWebhookController } from './stripe-webhook.controller'
import { StripeWebhookService } from './stripe-webhook.service'

@Module({
	imports: [CheckoutModule],
	controllers: [StripeWebhookController],
	providers: [StripeWebhookService],
})
export class WebhooksModule {}
