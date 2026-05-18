import {
	BadRequestException,
	Controller,
	Headers,
	HttpCode,
	Logger,
	Post,
	Req,
} from '@nestjs/common'
import type { Request } from 'express'
import { StripeClient } from '../checkout/stripe.client'
import { StripeWebhookService } from './stripe-webhook.service'

@Controller('api/webhooks/stripe')
export class StripeWebhookController {
	private readonly log = new Logger(StripeWebhookController.name)

	constructor(
		private readonly stripe: StripeClient,
		private readonly service: StripeWebhookService,
	) {}

	@Post()
	@HttpCode(200)
	async receive(
		@Req() req: Request,
		@Headers('stripe-signature') sig: string,
	): Promise<{ received: true }> {
		// express.raw() mounted in main.ts populates req.body as Buffer
		const rawBody = req.body as Buffer
		if (!sig) {
			this.log.warn('Missing stripe-signature header')
			throw new BadRequestException('Missing stripe-signature')
		}
		let event
		try {
			event = this.stripe.stripe.webhooks.constructEvent(
				rawBody,
				sig,
				this.stripe.webhookSecret,
			)
		} catch (e) {
			this.log.error(`Invalid signature: ${(e as Error).message}`)
			throw new BadRequestException('Invalid signature')
		}
		// eslint-disable-next-line @typescript-eslint/no-unsafe-argument
		await this.service.handle(event)
		return { received: true }
	}
}
