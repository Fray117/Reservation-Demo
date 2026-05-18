import {
	HttpException,
	HttpStatus,
	Injectable,
	Logger,
	NotFoundException,
} from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { SeatsService } from '../seats/seats.service'
import { StripeClient } from '../checkout/stripe.client'

function effectiveStatus(status: string, expiresAt: Date | null): string {
	return status === 'pending' && expiresAt && expiresAt < new Date()
		? 'expired'
		: status
}

@Injectable()
export class ReservationsService {
	private readonly log = new Logger(ReservationsService.name)

	constructor(
		private readonly prisma: PrismaService,
		private readonly seats: SeatsService,
		private readonly stripe: StripeClient,
	) {}

	async listUserReservations(userId: string) {
		const reservations = await this.prisma.reservation.findMany({
			where: { userId },
			include: {
				seat: {
					select: { label: true },
				},
			},
			orderBy: { createdAt: 'desc' },
		})

		return reservations.map((r) => {
			return {
				id: r.id,
				seatId: r.seatId,
				seatLabel: r.seat.label,
				status: effectiveStatus(r.status, r.expiresAt),
				createdAt: r.createdAt,
				confirmedAt: r.confirmedAt,
				stripeSessionId: r.stripeSessionId,
				stripePaymentIntent: r.stripePaymentIntent,
				needsManualReview: r.needsManualReview,
			}
		})
	}

	async getBySessionId(sessionId: string, userId: string) {
		const r = await this.prisma.reservation.findUnique({
			where: { stripeSessionId: sessionId },
			include: { seat: { select: { label: true, status: true } } },
		})
		if (!r || r.userId !== userId) throw new NotFoundException()
		return {
			id: r.id,
			status: effectiveStatus(r.status, r.expiresAt),
			seatLabel: r.seat.label,
			confirmedAt: r.confirmedAt,
			needsManualReview: r.needsManualReview,
		}
	}

	async cancelReservation(stripeSessionId: string, userId: string) {
		const reservation = await this.prisma.reservation.findUnique({
			where: { stripeSessionId },
			include: { seat: true },
		})

		if (!reservation || reservation.userId !== userId) {
			throw new NotFoundException('Reservation not found')
		}

		if (reservation.status !== 'pending') {
			return { success: true }
		}

		await this.prisma.$transaction(async (tx) => {
			// Lock row to block concurrent seat mutations during cancel
			await tx.$queryRaw<{ id: string }[]>(
				Prisma.sql`SELECT id FROM "Seat" WHERE id = ${reservation.seatId} FOR UPDATE`,
			)

			await tx.seat.update({
				where: { id: reservation.seatId },
				data: { status: 'available', heldBy: null, heldUntil: null },
			})

			await tx.reservation.update({
				where: { id: reservation.id },
				data: { status: 'cancelled' },
			})
		})

		this.log.log(
			`Cancelled reservation=${reservation.id} seat=${reservation.seatId} user=${userId}`,
		)
		return { success: true }
	}

	async resumePayment(reservationId: string, userId: string) {
		const reservation = await this.prisma.reservation.findUnique({
			where: { id: reservationId },
			include: { seat: true },
		})

		if (!reservation || reservation.userId !== userId) {
			throw new NotFoundException('Reservation not found')
		}

		if (reservation.status !== 'pending') {
			throw new HttpException(
				'Only pending reservations can resume payment',
				HttpStatus.BAD_REQUEST,
			)
		}

		const { seatId } = reservation

		// Try to extend existing hold; if expired, re-acquire it (seat may be free again)
		let hold: { seatId: string; heldUntil: Date }
		try {
			hold = await this.seats.extendHoldForCheckout(seatId, userId, 30)
		} catch {
			// Hold expired — try to re-acquire the seat
			try {
				await this.seats.holdSeat(seatId, userId)
				hold = await this.seats.extendHoldForCheckout(
					seatId,
					userId,
					30,
				)
				this.log.log(`Re-acquired hold on seat=${seatId} for resume`)
			} catch {
				throw new HttpException(
					'Seat is no longer available',
					HttpStatus.CONFLICT,
				)
			}
		}

		// Create new Stripe session
		const idemKey = `resume-${reservationId}-${hold.heldUntil.getTime()}`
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
							product_data: {
								name: `Seat ${reservation.seat.label}`,
							},
						},
					},
				],
				expires_at: expiresAtSec,
				success_url: `${this.stripe.successUrl}?session_id={CHECKOUT_SESSION_ID}`,
				cancel_url: this.stripe.cancelUrl,
				metadata: { seatId, userId, resumedFrom: reservationId },
				client_reference_id: userId,
			},
			{ idempotencyKey: idemKey },
		)

		if (!session.url) {
			throw new Error('Stripe did not return a checkout URL')
		}

		// Update reservation with new session ID and refreshed expiry
		await this.prisma.reservation.update({
			where: { id: reservationId },
			data: { stripeSessionId: session.id, expiresAt: hold.heldUntil },
		})

		this.log.log(
			`Resumed payment for reservation=${reservationId} session=${session.id}`,
		)
		return { url: session.url }
	}
}
