import {
	ConflictException,
	HttpException,
	HttpStatus,
	Inject,
	Injectable,
	NotFoundException,
} from '@nestjs/common'
import { CACHE_MANAGER, type Cache } from '@nestjs/cache-manager'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'

const SEAT_LAYOUT_KEY = 'seats:layout'
const HOLD_MINUTES = 3

type SeatRow = {
	id: string
	label: string
	status: 'available' | 'pending' | 'reserved'
	heldBy: string | null
	heldUntil: Date | null
	updatedAt: Date
}

type SeatLayout = { id: string; label: string }[]

@Injectable()
export class SeatsService {
	constructor(
		private readonly prisma: PrismaService,
		@Inject(CACHE_MANAGER) private readonly cache: Cache,
	) {}

	private isOwnHold(seat: SeatRow, userId: string, now: Date): boolean {
		return (
			seat.status === 'pending' &&
			seat.heldBy === userId &&
			seat.heldUntil != null &&
			seat.heldUntil >= now
		)
	}

	/** Cached static layout (id+label only); seat status read live. */
	private async getLayout(): Promise<SeatLayout> {
		const cached = await this.cache.get<SeatLayout>(SEAT_LAYOUT_KEY)
		if (cached) return cached
		const rows = await this.prisma.seat.findMany({
			select: { id: true, label: true },
			orderBy: { label: 'asc' },
		})
		await this.cache.set(SEAT_LAYOUT_KEY, rows, 0) // 0 = never expire
		return rows
	}

	/** Lazy-expire stale pending holds. Returns live seat list. */
	async list() {
		const layout = await this.getLayout()
		await this.prisma.seat.updateMany({
			where: {
				status: 'pending',
				heldUntil: { lt: new Date() },
			},
			data: { status: 'available', heldBy: null, heldUntil: null },
		})
		const rows = await this.prisma.seat.findMany({
			where: { id: { in: layout.map((s) => s.id) } },
			orderBy: { label: 'asc' },
		})
		return rows.map((r) => ({
			id: r.id,
			label: r.label,
			status: r.status,
			heldUntil: r.heldUntil,
		}))
	}

	/**
	 * Atomically claim a seat for `userId` for HOLD_MINUTES.
	 * Implements CLAUDE.md canonical FOR UPDATE flow.
	 * Throws 404 if seat missing, 409 if taken.
	 */
	async holdSeat(seatId: string, userId: string) {
		return this.prisma.$transaction(async (tx) => {
			// Release any previous holds by this user (single-hold enforcement)
			await tx.$executeRaw(
				Prisma.sql`UPDATE "Seat"
                   SET status = 'available', "heldBy" = NULL, "heldUntil" = NULL
                   WHERE "heldBy" = ${userId} AND status = 'pending'`,
			)

			const rows = await tx.$queryRaw<SeatRow[]>(
				Prisma.sql`SELECT id, label, status::text as status, "heldBy", "heldUntil", "updatedAt"
                   FROM "Seat" WHERE id = ${seatId} FOR UPDATE`,
			)
			const seat = rows[0]
			if (!seat) throw new NotFoundException('Seat not found')

			const now = new Date()
			const canClaim =
				seat.status === 'available' ||
				(seat.status === 'pending' &&
					seat.heldUntil != null &&
					seat.heldUntil < now)

			if (!canClaim) {
				throw new ConflictException('Seat is not available')
			}

			const heldUntil = new Date(now.getTime() + HOLD_MINUTES * 60_000)
			await tx.$executeRaw(
				Prisma.sql`UPDATE "Seat"
                   SET status = 'pending', "heldBy" = ${userId},
                       "heldUntil" = ${heldUntil}, "updatedAt" = NOW()
                   WHERE id = ${seatId}`,
			)
			return { seatId, heldUntil, label: seat.label }
		})
	}

	/**
	 * Extend an existing user-owned hold to checkout window.
	 * Used by checkout service. Throws 410 if expired/lost.
	 */
	async extendHoldForCheckout(
		seatId: string,
		userId: string,
		minutes: number,
	) {
		return this.prisma.$transaction(async (tx) => {
			const rows = await tx.$queryRaw<SeatRow[]>(
				Prisma.sql`SELECT id, label, status::text as status, "heldBy", "heldUntil"
                   FROM "Seat" WHERE id = ${seatId} FOR UPDATE`,
			)
			const seat = rows[0]
			if (!seat) throw new NotFoundException('Seat not found')
			const now = new Date()
			if (!this.isOwnHold(seat, userId, now)) {
				throw new HttpException(
					'Hold expired or not yours',
					HttpStatus.GONE,
				)
			}
			const heldUntil = new Date(now.getTime() + minutes * 60_000)
			await tx.$executeRaw(
				Prisma.sql`UPDATE "Seat"
                   SET "heldUntil" = ${heldUntil}, "updatedAt" = NOW()
                   WHERE id = ${seatId}`,
			)
			return { seatId, label: seat.label, heldUntil }
		})
	}

	/**
	 * Validate that user still owns a valid hold on this seat.
	 * Does NOT extend the hold (keeps original heldUntil).
	 * Used by frontend to confirm user intent before proceeding to checkout.
	 * Throws 410 GONE if expired or not owned by user.
	 */
	async confirmSeat(seatId: string, userId: string) {
		return this.prisma.$transaction(async (tx) => {
			const rows = await tx.$queryRaw<SeatRow[]>(
				Prisma.sql`SELECT id, label, status::text as status, "heldBy", "heldUntil"
                   FROM "Seat" WHERE id = ${seatId} FOR UPDATE`,
			)
			const seat = rows[0]
			if (!seat) throw new NotFoundException('Seat not found')

			const now = new Date()
			if (!this.isOwnHold(seat, userId, now)) {
				throw new HttpException(
					'Hold expired or not yours',
					HttpStatus.GONE,
				)
			}

			return {
				seatId,
				label: seat.label,
				heldUntil: seat.heldUntil,
				confirmed: true,
			}
		})
	}
}
