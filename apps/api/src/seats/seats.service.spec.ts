/* eslint-disable @typescript-eslint/no-unsafe-return */
import { Test } from '@nestjs/testing'
import { CACHE_MANAGER } from '@nestjs/cache-manager'
import { ConflictException, HttpException, HttpStatus } from '@nestjs/common'
import { SeatsService } from './seats.service'
import { PrismaService } from '../prisma/prisma.service'

// Minimal mock of a PrismaService for unit tests.
// Integration tests against real DB would catch lock semantics more fully;
// these verify the service's branching logic under simulated DB state.
const makePrismaMock = () => ({
	seat: {
		findMany: jest.fn(),
		updateMany: jest.fn().mockResolvedValue({ count: 0 }),
	},
	$transaction: jest.fn(),
	$queryRaw: jest.fn(),
	$executeRaw: jest.fn(),
})

const makeCacheMock = () => ({
	get: jest.fn().mockResolvedValue(null),
	set: jest.fn().mockResolvedValue(undefined),
})

describe('SeatsService', () => {
	let service: SeatsService
	let prisma: ReturnType<typeof makePrismaMock>

	beforeEach(async () => {
		prisma = makePrismaMock()
		const mod = await Test.createTestingModule({
			providers: [
				SeatsService,
				{ provide: PrismaService, useValue: prisma },
				{ provide: CACHE_MANAGER, useValue: makeCacheMock() },
			],
		}).compile()
		service = mod.get(SeatsService)
	})

	describe('holdSeat', () => {
		it('claims an available seat and returns heldUntil', async () => {
			const seatId = 'seat-1'
			const userId = 'user-1'
			const fakeSeat = {
				id: seatId,
				label: 'A1',
				status: 'available',
				heldBy: null,
				heldUntil: null,
				updatedAt: new Date(),
			}

			prisma.$transaction.mockImplementation((fn: (tx: any) => any) => {
				const tx = {
					$queryRaw: jest.fn().mockResolvedValue([fakeSeat]),
					$executeRaw: jest.fn().mockResolvedValue(1),
				}
				return fn(tx)
			})

			const result = await service.holdSeat(seatId, userId)
			expect(result.seatId).toBe(seatId)
			expect(result.heldUntil).toBeInstanceOf(Date)
		})

		it('throws 409 when seat is pending and held by another user', async () => {
			const seatId = 'seat-1'
			const userId = 'user-1'
			const heldUntil = new Date(Date.now() + 60_000) // still valid
			const fakeSeat = {
				id: seatId,
				label: 'A1',
				status: 'pending',
				heldBy: 'other-user',
				heldUntil,
				updatedAt: new Date(),
			}

			prisma.$transaction.mockImplementation((fn: (tx: any) => any) => {
				const tx = {
					$queryRaw: jest.fn().mockResolvedValue([fakeSeat]),
					$executeRaw: jest.fn(),
				}
				return fn(tx)
			})

			await expect(service.holdSeat(seatId, userId)).rejects.toThrow(
				ConflictException,
			)
		})

		it('claims expired-pending seat (hold expired)', async () => {
			const seatId = 'seat-1'
			const userId = 'user-2'
			const heldUntil = new Date(Date.now() - 1000) // expired
			const fakeSeat = {
				id: seatId,
				label: 'A1',
				status: 'pending',
				heldBy: 'user-1',
				heldUntil,
				updatedAt: new Date(),
			}

			prisma.$transaction.mockImplementation((fn: (tx: any) => any) => {
				const tx = {
					$queryRaw: jest.fn().mockResolvedValue([fakeSeat]),
					$executeRaw: jest.fn().mockResolvedValue(1),
				}
				return fn(tx)
			})

			const result = await service.holdSeat(seatId, userId)
			expect(result.seatId).toBe(seatId)
		})

		it('throws 409 when seat is reserved', async () => {
			const seatId = 'seat-1'
			const fakeSeat = {
				id: seatId,
				label: 'A1',
				status: 'reserved',
				heldBy: null,
				heldUntil: null,
				updatedAt: new Date(),
			}

			prisma.$transaction.mockImplementation((fn: (tx: any) => any) => {
				const tx = {
					$queryRaw: jest.fn().mockResolvedValue([fakeSeat]),
					$executeRaw: jest.fn(),
				}
				return fn(tx)
			})

			await expect(service.holdSeat(seatId, 'user-1')).rejects.toThrow(
				ConflictException,
			)
		})
	})

	describe('extendHoldForCheckout', () => {
		it('throws 410 when hold expired', async () => {
			const seatId = 'seat-1'
			const userId = 'user-1'
			const expired = new Date(Date.now() - 1000)
			const fakeSeat = {
				id: seatId,
				status: 'pending',
				heldBy: userId,
				heldUntil: expired,
			}

			prisma.$transaction.mockImplementation((fn: (tx: any) => any) => {
				const tx = {
					$queryRaw: jest.fn().mockResolvedValue([fakeSeat]),
					$executeRaw: jest.fn(),
				}
				return fn(tx)
			})

			await expect(
				service.extendHoldForCheckout(seatId, userId, 10),
			).rejects.toThrow(HttpException)
			await expect(
				service.extendHoldForCheckout(seatId, userId, 10),
			).rejects.toMatchObject({ status: HttpStatus.GONE })
		})

		it('throws 410 when hold belongs to different user', async () => {
			const seatId = 'seat-1'
			const heldUntil = new Date(Date.now() + 60_000)
			const fakeSeat = {
				id: seatId,
				status: 'pending',
				heldBy: 'other-user',
				heldUntil,
			}

			prisma.$transaction.mockImplementation((fn: (tx: any) => any) => {
				const tx = {
					$queryRaw: jest.fn().mockResolvedValue([fakeSeat]),
					$executeRaw: jest.fn(),
				}
				return fn(tx)
			})

			await expect(
				service.extendHoldForCheckout(seatId, 'user-1', 10),
			).rejects.toThrow(HttpException)
		})
	})
})
