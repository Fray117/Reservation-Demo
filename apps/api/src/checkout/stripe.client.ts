import { Injectable } from '@nestjs/common'
import Stripe from 'stripe'

// ReturnType trick avoids the StripeConstructor namespace vs type ambiguity in nodenext CJS.
type StripeInstance = ReturnType<typeof Stripe>

@Injectable()
export class StripeClient {
	readonly stripe: StripeInstance
	readonly webhookSecret: string
	readonly priceAmount: number
	readonly currency: string
	readonly successUrl: string
	readonly cancelUrl: string

	constructor() {
		const key = process.env.STRIPE_SECRET_KEY
		if (!key) throw new Error('STRIPE_SECRET_KEY missing')
		this.stripe = new Stripe(key)
		this.webhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? ''
		this.priceAmount = Number(process.env.STRIPE_PRICE_AMOUNT ?? 2500)
		this.currency = process.env.STRIPE_CURRENCY ?? 'usd'
		this.successUrl =
			process.env.SUCCESS_URL ?? 'http://localhost:3000/success'
		this.cancelUrl = `${process.env.CANCEL_URL ?? 'http://localhost:3000/cancel'}?session_id={CHECKOUT_SESSION_ID}`
	}
}
