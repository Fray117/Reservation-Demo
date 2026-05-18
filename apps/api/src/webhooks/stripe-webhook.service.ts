import { Injectable, Logger } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { StripeClient } from '../checkout/stripe.client'

// Minimal local types — avoids nodenext CJS namespace resolution issues with Stripe v22.
type StripeEvent = {
	id: string
	type: string
	data: { object: StripeCheckoutSession | StripePaymentIntent | StripeCharge }
}
type StripeCheckoutSession = {
	id: string
	payment_status: string
	payment_intent: string | { id: string } | null
	metadata: Record<string, string> | null
}
type StripePaymentIntent = { id: string }
type StripeCharge = {
	payment_intent: string | { id: string } | null
}

type SeatRow = {
	id: string
	status: 'available' | 'pending' | 'reserved'
	heldBy: string | null
	heldUntil: Date | null
}

@Injectable()
export class StripeWebhookService {
	private readonly log = new Logger(StripeWebhookService.name)

	constructor(
		private readonly prisma: PrismaService,
		private readonly stripe: StripeClient,
	) {}

	/** Returns true if event was newly processed, false if duplicate. */
	private async markProcessed(event: StripeEvent): Promise<boolean> {
		try {
			await this.prisma.processedEvent.create({
				data: { eventId: event.id, type: event.type },
			})
			return true
		} catch (e) {
			if (
				e instanceof Prisma.PrismaClientKnownRequestError &&
				e.code === 'P2002'
			) {
				return false
			}
			throw e
		}
	}

	async handle(event: StripeEvent): Promise<void> {
		const fresh = await this.markProcessed(event)
		if (!fresh) {
			this.log.log(`Duplicate ${event.id} (${event.type}) — ack 200`)
			return
		}
		this.log.log(`Processing ${event.id} (${event.type})`)

		switch (event.type) {
			case 'checkout.session.completed':
				await this.handleCompleted(
					event.data.object as StripeCheckoutSession,
				)
				return
			case 'payment_intent.succeeded':
				// Defensive: also try to confirm if completed didn't fire.
				await this.handlePaymentIntentSucceeded(
					event.data.object as StripePaymentIntent,
				)
				return
			case 'charge.refunded':
			case 'charge.dispute.created':
				await this.handleRelease(event.data.object as StripeCharge)
				return
			default:
				this.log.debug(`Ignored event type ${event.type}`)
		}
	}

	private async handleCompleted(session: StripeCheckoutSession) {
		if (session.payment_status !== 'paid') {
			this.log.warn(`Session ${session.id} completed but not paid — skip`)
			return
		}
		const seatId = session.metadata?.seatId
		const userId = session.metadata?.userId
		if (!seatId || !userId) {
			this.log.error(`Session ${session.id} missing metadata`)
			return
		}
		await this.confirmOrHonor(
			session.id,
			seatId,
			userId,
			typeof session.payment_intent === 'string'
				? session.payment_intent
				: (session.payment_intent?.id ?? null),
		)
	}

	private async handlePaymentIntentSucceeded(pi: StripePaymentIntent) {
		// Find reservation by payment intent or session id if persisted.
		const r = await this.prisma.reservation.findFirst({
			where: { stripePaymentIntent: pi.id },
		})
		if (r) return // already linked + confirmed by session.completed
		// Else: look up session for this payment intent and reuse.
		const list = await this.stripe.stripe.checkout.sessions.list({
			payment_intent: pi.id,
			limit: 1,
		})
		const session = list.data[0] as unknown as StripeCheckoutSession
		if (!session) {
			this.log.warn(`No checkout session for PI ${pi.id}`)
			return
		}
		await this.handleCompleted(session)
	}

	/**
	 * Core confirmation. Acquires seat lock, applies honor-payment policy.
	 */
	private async confirmOrHonor(
		sessionId: string,
		seatId: string,
		userId: string,
		paymentIntent: string | null,
	) {
		const pendingRefund = await this.prisma.$transaction(async (tx) => {
			const rows = await tx.$queryRaw<SeatRow[]>(
				Prisma.sql`SELECT id, status::text as status, "heldBy", "heldUntil"
                   FROM "Seat" WHERE id = ${seatId} FOR UPDATE`,
			)
			const seat = rows[0]
			if (!seat) {
				this.log.error(`Webhook: seat ${seatId} not found`)
				return
			}

			// Find this user's pending reservation row for this session.
			const reservation = await tx.reservation.findUnique({
				where: { stripeSessionId: sessionId },
			})
			if (!reservation) {
				this.log.error(
					`Webhook: no reservation for session ${sessionId}`,
				)
				return
			}

			// Case A: seat already reserved by SOMEONE ELSE (Case #5 conflict branch).
			if (seat.status === 'reserved') {
				const winner = await tx.reservation.findFirst({
					where: { seatId, status: 'confirmed' },
				})
				if (winner && winner.userId !== userId) {
					this.log.warn(
						`Double-book on seat=${seatId}; refunding late payer user=${userId} session=${sessionId}`,
					)
					await tx.reservation.update({
						where: { id: reservation.id },
						data: {
							status: 'refunded',
							needsManualReview: true,
							stripePaymentIntent: paymentIntent,
						},
					})
					return paymentIntent // signal refund needed post-commit
				}
			}

			// Case B: honor-payment. Grant the seat regardless of held_until state,
			// as long as no other user owns it.
			await tx.$executeRaw(
				Prisma.sql`UPDATE "Seat"
                   SET status = 'reserved', "heldBy" = NULL, "heldUntil" = NULL,
                       "updatedAt" = NOW()
                   WHERE id = ${seatId}`,
			)
			await tx.reservation.update({
				where: { id: reservation.id },
				data: {
					status: 'confirmed',
					confirmedAt: new Date(),
					stripePaymentIntent: paymentIntent,
				},
			})
			this.log.log(
				`Confirmed seat=${seatId} for user=${userId} session=${sessionId}`,
			)
			return null
		})

		// Post-commit refund (CLAUDE.md rule: no external calls inside tx).
		if (pendingRefund) {
			try {
				await this.stripe.stripe.refunds.create({
					payment_intent: pendingRefund,
				})
				this.log.log(`Refunded late payer PI=${pendingRefund}`)
			} catch (e) {
				// Case #14 — log + alert. needsManualReview already set.
				this.log.error(
					`Refund failed PI=${pendingRefund}: ${(e as Error).message}`,
				)
			}
		}
	}

	/** Release seat back to available on refund/dispute (Case #15). */
	private async handleRelease(charge: StripeCharge) {
		const pi =
			typeof charge.payment_intent === 'string'
				? charge.payment_intent
				: charge.payment_intent?.id
		if (!pi) return
		const reservation = await this.prisma.reservation.findFirst({
			where: { stripePaymentIntent: pi, status: 'confirmed' },
		})
		if (!reservation) return
		await this.prisma.$transaction(async (tx) => {
			await tx.reservation.update({
				where: { id: reservation.id },
				data: { status: 'refunded' },
			})
			await tx.$executeRaw(
				Prisma.sql`UPDATE "Seat"
                   SET status = 'available', "heldBy" = NULL, "heldUntil" = NULL,
                       "updatedAt" = NOW()
                   WHERE id = ${reservation.seatId}`,
			)
		})
		this.log.log(`Released seat=${reservation.seatId} after refund/dispute`)
	}
}
