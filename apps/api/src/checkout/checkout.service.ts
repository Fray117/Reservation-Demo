import { Injectable, Logger } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { SeatsService } from '../seats/seats.service'
import { StripeClient } from './stripe.client'

const CHECKOUT_HOLD_MINUTES = 30

@Injectable()
export class CheckoutService {
	private readonly log = new Logger(CheckoutService.name)

	constructor(
		private readonly prisma: PrismaService,
		private readonly seats: SeatsService,
		private readonly stripe: StripeClient,
	) {}

	/**
	 * 1. Extend hold to 30 minutes (verifies ownership; throws 410 if expired).
	 *    Transaction commits BEFORE any Stripe call (CLAUDE.md rule #3).
	 * 2. Create Stripe Checkout Session with idempotency key.
	 * 3. Persist pending Reservation linked to stripeSessionId.
	 * 4. Return Stripe URL.
	 */
	async createSession(
		seatId: string,
		userId: string,
	): Promise<{ url: string }> {
		const hold = await this.seats.extendHoldForCheckout(
			seatId,
			userId,
			CHECKOUT_HOLD_MINUTES,
		)

		// Idempotency: same seat+user+heldUntil ⇒ same Stripe session reused.
		const idemKey = `checkout-${seatId}-${userId}-${hold.heldUntil.getTime()}`
		const expiresAtSec = Math.floor(hold.heldUntil.getTime() / 1000)

		const session = await this.stripe.stripe.checkout.sessions.create(
			{
				mode: 'payment',
				payment_method_types: ['card'],
				line_items: [
					{
						quantity: 1,
						price_data: {
							currency: this.stripe.currency,
							unit_amount: this.stripe.priceAmount,
							product_data: { name: `Seat ${hold.label}` },
						},
					},
				],
				expires_at: expiresAtSec,
				success_url: `${this.stripe.successUrl}?session_id={CHECKOUT_SESSION_ID}`,
				cancel_url: this.stripe.cancelUrl,
				metadata: { seatId, userId },
				client_reference_id: userId,
			},
			{ idempotencyKey: idemKey },
		)

		if (!session.url) {
			throw new Error('Stripe did not return a checkout URL')
		}

		// Persist pending reservation. Upsert because Stripe idempotency may return
		// the same session twice on retried client calls.
		await this.prisma.reservation.upsert({
			where: { stripeSessionId: session.id },
			update: {},
			create: {
				seatId,
				userId,
				stripeSessionId: session.id,
				status: 'pending',
				expiresAt: hold.heldUntil,
			},
		})

		this.log.log(
			`Checkout session ${session.id} for seat=${seatId} user=${userId}`,
		)
		return { url: session.url }
	}
}
