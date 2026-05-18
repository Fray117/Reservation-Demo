import { Test, TestingModule } from '@nestjs/testing'
import { INestApplication } from '@nestjs/common'
import { CacheModule } from '@nestjs/cache-manager'
import { PrismaModule } from '../src/prisma/prisma.module'
import { SeatsService } from '../src/seats/seats.service'
import { PrismaService } from '../src/prisma/prisma.service'

/**
 * Integration test: verifies Postgres FOR UPDATE serializes concurrent holdSeat()
 * calls so exactly one wins and the rest get 409 (Cases #1 and #16 in CLAUDE.md).
 *
 * Requires DATABASE_URL env var pointing at a seeded Postgres instance.
 * Run: pnpm --filter api test:e2e -- --testPathPattern=concurrency
 */
describe('SeatsService — concurrency (e2e)', () => {
	let app: INestApplication
	let seatsService: SeatsService
	let prisma: PrismaService
	let seatId: string

	beforeAll(async () => {
		const moduleFixture: TestingModule = await Test.createTestingModule({
			imports: [CacheModule.register({ isGlobal: true }), PrismaModule],
			providers: [SeatsService],
		}).compile()

		app = moduleFixture.createNestApplication()
		await app.init()

		seatsService = app.get(SeatsService)
		prisma = app.get(PrismaService)

		const seat = await prisma.seat.findFirstOrThrow({
			where: { label: 'A1' },
		})
		seatId = seat.id
	})

	beforeEach(async () => {
		await prisma.seat.update({
			where: { id: seatId },
			data: { status: 'available', heldBy: null, heldUntil: null },
		})
	})

	afterAll(async () => {
		await prisma.seat.update({
			where: { id: seatId },
			data: { status: 'available', heldBy: null, heldUntil: null },
		})
		await app.close()
	})

	it('exactly one concurrent hold wins, rest get 409 (Cases #1, #16)', async () => {
		const results = await Promise.allSettled([
			seatsService.holdSeat(seatId, 'user-concurrent-1'),
			seatsService.holdSeat(seatId, 'user-concurrent-2'),
			seatsService.holdSeat(seatId, 'user-concurrent-3'),
		])

		const fulfilled = results.filter((r) => r.status === 'fulfilled')
		const rejected = results.filter((r) => r.status === 'rejected')

		expect(fulfilled).toHaveLength(1)
		expect(rejected).toHaveLength(2)

		for (const r of rejected) {
			// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion, @typescript-eslint/no-unsafe-member-access
			expect((r as PromiseRejectedResult).reason.status).toBe(409)
		}

		const seat = await prisma.seat.findUniqueOrThrow({
			where: { id: seatId },
		})
		expect(seat.status).toBe('pending')
		expect(seat.heldBy).not.toBeNull()
		expect(seat.heldUntil).not.toBeNull()
		expect(seat.heldUntil!.getTime()).toBeGreaterThan(Date.now())
	})
})
